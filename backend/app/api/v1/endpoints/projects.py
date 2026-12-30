from datetime import datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import (
    AuthUser,
    get_current_user,
    get_scoped_customer_ids,
    require_permissions,
)
from app.models.entities import (
    AuditLog,
    CityScoringPolicy,
    CustomerFollowup,
    CustomerOrg,
    DictProject,
    Opportunity,
    OpportunityFollowup,
    PolicySignal,
    ProjectWeeklyUpdate,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.api.v1.endpoints.focus import compute_focus_meta, is_customer_a_grade

router = APIRouter(prefix="/projects", tags=["Projects & Share Scoring"])


def compute_share_and_city_score(
    projects: list[DictProject],
    policy: CityScoringPolicy | None,
    *,
    exclude_ignored_override: bool | None = None,
) -> dict[str, Any]:
    """
    计算中标/丢标/忽略分布、数量份额、金额份额与市公司下发口径评分。
    口径说明：
    - 中标 (won)：我方中标
    - 丢标 (lost_competitor)：被其他运营商中标
    - 忽略 (ignored)：未中标也未被其他运营商中标（默认不计入运营商有效竞争盘子，可按市公司口径开关调整）
    """
    exclude_ignored = (
        exclude_ignored_override
        if exclude_ignored_override is not None
        else (policy.exclude_ignored if policy else True)
    )

    won_list = [p for p in projects if p.bid_outcome == "won"]
    lost_list = [p for p in projects if p.bid_outcome == "lost_competitor"]
    ignored_list = [p for p in projects if p.bid_outcome == "ignored"]
    in_progress_list = [p for p in projects if p.bid_outcome == "in_progress"]

    won_count = len(won_list)
    lost_count = len(lost_list)
    ignored_count = len(ignored_list)

    won_amount = sum(float(p.contract_amount_wan or p.amount_wan or 0) for p in won_list)
    lost_amount = sum(float(p.amount_wan or 0) for p in lost_list)
    ignored_amount = sum(float(p.amount_wan or 0) for p in ignored_list)
    in_progress_amount = sum(float(p.amount_wan or 0) for p in in_progress_list)

    denom_count = won_count + lost_count + (0 if exclude_ignored else ignored_count)
    denom_amount = won_amount + lost_amount + (0.0 if exclude_ignored else ignored_amount)

    count_share = (won_count / denom_count) if denom_count > 0 else 0.0
    amount_share = (won_amount / denom_amount) if denom_amount > 0 else 0.0

    # 市公司下发口径评分计算
    cw = float(policy.count_share_weight) if policy else 0.40
    aw = float(policy.amount_share_weight) if policy else 0.60
    tc = float(policy.target_count_share) if policy else 0.50
    ta = float(policy.target_amount_share) if policy else 0.55
    base_score = float(policy.base_score) if policy else 100.0
    bonus_cap = float(policy.bonus_cap) if policy else 120.0

    count_ratio = (count_share / tc) if tc > 0 else 0.0
    amount_ratio = (amount_share / ta) if ta > 0 else 0.0
    raw_score = base_score * (cw * count_ratio + aw * amount_ratio)
    final_score = round(min(raw_score, bonus_cap), 2)

    return {
        "counts": {
            "total": len(projects),
            "in_progress": len(in_progress_list),
            "won": won_count,
            "lost_competitor": lost_count,
            "ignored": ignored_count,
            "effective_market_count": denom_count,
        },
        "amounts_wan": {
            "in_progress": round(in_progress_amount, 2),
            "won": round(won_amount, 2),
            "lost_competitor": round(lost_amount, 2),
            "ignored": round(ignored_amount, 2),
            "effective_market_amount": round(denom_amount, 2),
        },
        "shares": {
            "count_share": round(count_share, 4),
            "count_share_pct": round(count_share * 100, 2),
            "amount_share": round(amount_share, 4),
            "amount_share_pct": round(amount_share * 100, 2),
        },
        "city_scoring": {
            "policy_code": policy.policy_code if policy else "DEFAULT",
            "policy_name": policy.policy_name if policy else "默认市公司口径",
            "exclude_ignored": exclude_ignored,
            "count_share_weight": cw,
            "amount_share_weight": aw,
            "target_count_share_pct": round(tc * 100, 1),
            "target_amount_share_pct": round(ta * 100, 1),
            "base_score": base_score,
            "bonus_cap": bonus_cap,
            "computed_score": final_score,
            "formula_note": (
                f"得分 = min({bonus_cap}, {base_score} × ({cw}×(数量份额{round(count_share*100,1)}%/{round(tc*100,1)}%) "
                f"+ {aw}×(金额份额{round(amount_share*100,1)}%/{round(ta*100,1)}%)))"
            ),
        },
    }


def _get_active_policy(db: Session) -> CityScoringPolicy | None:
    return db.execute(
        select(CityScoringPolicy)
        .where(CityScoringPolicy.is_active == True)  # noqa: E712
        .order_by(desc(CityScoringPolicy.id))
        .limit(1)
    ).scalar_one_or_none()


@router.get("", response_model=ApiResponse[dict[str, Any]])
async def list_projects(
    request: Request,
    bid_outcome: str | None = Query(default=None),
    health_status: str | None = Query(default=None),
    stage: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    scoped_ids = get_scoped_customer_ids(db, current_user)
    stmt = select(DictProject).where(DictProject.is_deleted == False).order_by(desc(DictProject.id))  # noqa: E712
    if scoped_ids is not None:
        if not scoped_ids:
            policy = _get_active_policy(db)
            return ApiResponse(
                data={"items": [], "share_summary": compute_share_and_city_score([], policy)},
                request_id=getattr(request.state, "request_id", ""),
            )
        stmt = stmt.where(DictProject.customer_id.in_(scoped_ids))

    all_scoped_projects = db.execute(stmt).scalars().all()
    filtered = [
        p
        for p in all_scoped_projects
        if (not bid_outcome or p.bid_outcome == bid_outcome)
        and (not health_status or p.health_status == health_status)
        and (not stage or p.stage == stage)
    ]

    cids = list({p.customer_id for p in filtered if p.customer_id})
    cust_map = (
        {
            c.id: c
            for c in db.execute(select(CustomerOrg).where(CustomerOrg.id.in_(cids))).scalars().all()
        }
        if cids
        else {}
    )
    opp_ids = list({p.opportunity_id for p in filtered if p.opportunity_id})
    opp_code_map = (
        {
            o.id: o.opportunity_code
            for o in db.execute(select(Opportunity).where(Opportunity.id.in_(opp_ids))).scalars().all()
        }
        if opp_ids
        else {}
    )
    now = datetime.utcnow()

    stage_progress_map = {
        "lead": 15,
        "clarify": 30,
        "proposal": 50,
        "approval": 65,
        "bidding": 80,
        "delivery": 95,
        "closed": 100,
    }

    def _extract_opp_code(p: DictProject) -> str:
        if p.opportunity_id and p.opportunity_id in opp_code_map:
            return opp_code_map[p.opportunity_id]
        for raw in (p.dict4_list_json, p.dict4_title_json):
            if isinstance(raw, dict):
                for k in ("oppCode", "opportunityCode", "businessCode", "projCode", "projectCode"):
                    v = raw.get(k)
                    if isinstance(v, str) and v.strip():
                        return v.strip()
        return p.project_code

    def _extract_node_name(p: DictProject) -> str:
        for raw in (p.dict4_list_json, p.dict4_title_json):
            if isinstance(raw, dict):
                for k in ("currentNodeName", "nodeName", "projStatusName", "stageName", "statusName"):
                    v = raw.get(k)
                    if isinstance(v, str) and v.strip():
                        return v.strip()
        return ""

    items: list[dict[str, Any]] = []
    for p in filtered:
        cust = cust_map.get(p.customer_id)
        is_a = is_customer_a_grade(cust.tags, cust.industry) if cust else False
        focus_meta = compute_focus_meta(p.focus_until, is_a, now)
        progress_pct = (
            100
            if p.bid_outcome in ("won", "lost_competitor", "ignored") or p.stage == "closed"
            else stage_progress_map.get(p.stage, 25)
        )
        updates = db.execute(
            select(ProjectWeeklyUpdate)
            .where(ProjectWeeklyUpdate.project_id == p.id)
            .order_by(desc(ProjectWeeklyUpdate.id))
            .limit(4)
        ).scalars().all()
        items.append(
            {
                "id": p.id,
                "project_code": p.project_code,
                "opportunity_code": _extract_opp_code(p),
                "unique_project_inst_id": p.unique_project_inst_id,
                "has_dict4_detail": bool(
                    p.dict4_title_json or p.dict4_process_json or p.dict4_nodes_json or p.dict4_list_json
                ),
                "dict4_synced_at": p.dict4_synced_at.isoformat() if p.dict4_synced_at else None,
                "name": p.name,
                "customer_id": p.customer_id,
                "customer_name": p.customer_name,
                "region": p.region,
                "industry": p.industry,
                "amount_wan": float(p.amount_wan),
                "contract_amount_wan": float(p.contract_amount_wan) if p.contract_amount_wan is not None else None,
                "stage": p.stage,
                "progress_pct": progress_pct,
                "current_node_name": _extract_node_name(p),
                "health_status": p.health_status,
                "health_reason": p.health_reason,
                "bid_outcome": p.bid_outcome,
                "competitor_name": p.competitor_name,
                "revenue_month": p.revenue_month,
                "owner_name": p.owner_name,
                "solution_manager_name": p.solution_manager_name,
                "last_followup_at": p.last_followup_at.isoformat() if p.last_followup_at else None,
                **focus_meta,
                "weekly_updates": [
                    {
                        "id": u.id,
                        "week_label": u.week_label,
                        "progress_summary": u.progress_summary,
                        "next_week_plan": u.next_week_plan or "",
                        "risks_or_blockers": u.risks_or_blockers or "",
                        "health_snapshot": u.health_snapshot,
                        "author_name": u.author_name,
                        "created_at": u.created_at.isoformat() if u.created_at else None,
                    }
                    for u in updates
                ],
            }
        )

    items.sort(key=lambda x: (1 if x["is_focused"] else 0, x["id"]), reverse=True)

    policy = _get_active_policy(db)
    return ApiResponse(
        data={
            "items": items,
            "share_summary": compute_share_and_city_score(all_scoped_projects, policy),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class CreateProjectRequest(BaseModel):
    name: str
    customer_id: int
    amount_wan: float
    stage: str = "lead"
    health_status: str = "green"
    health_reason: str = ""
    bid_outcome: str = "in_progress"
    competitor_name: str = ""
    revenue_month: str = ""
    solution_manager_name: str = ""


@router.post("", response_model=ApiResponse[dict[str, Any]])
async def create_project(
    payload: CreateProjectRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    customer = db.get(CustomerOrg, payload.customer_id)
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="所属客户不存在")

    scoped_ids = get_scoped_customer_ids(db, current_user)
    if scoped_ids is not None and customer.id not in scoped_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权为非管辖集团单位创建项目")

    code = f"PRJ-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
    rev_month = payload.revenue_month or datetime.utcnow().strftime("%Y-%m")
    proj = DictProject(
        project_code=code,
        name=payload.name.strip(),
        customer_id=customer.id,
        customer_name=customer.name,
        org_id=customer.org_id,
        region=customer.region,
        industry=customer.industry,
        amount_wan=Decimal(str(payload.amount_wan)),
        contract_amount_wan=Decimal(str(payload.amount_wan)) if payload.bid_outcome == "won" else None,
        stage=payload.stage,
        health_status=payload.health_status,
        health_reason=payload.health_reason,
        bid_outcome=payload.bid_outcome,
        competitor_name=payload.competitor_name,
        outcome_date=datetime.utcnow() if payload.bid_outcome != "in_progress" else None,
        revenue_month=rev_month,
        owner_id=current_user.id,
        owner_name=current_user.display_name,
        solution_manager_name=payload.solution_manager_name,
        last_followup_at=datetime.utcnow(),
    )
    db.add(proj)
    db.commit()
    db.refresh(proj)

    write_audit_log(
        db,
        action="create",
        resource_type="dict_project",
        resource_id=str(proj.id),
        detail={"project_code": proj.project_code, "name": proj.name, "amount_wan": payload.amount_wan},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": proj.id, "project_code": proj.project_code},
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdateOutcomeRequest(BaseModel):
    bid_outcome: str  # in_progress / won / lost_competitor / ignored
    stage: str | None = None
    health_status: str | None = None
    health_reason: str | None = None
    contract_amount_wan: float | None = None
    competitor_name: str | None = None
    revenue_month: str | None = None


@router.patch("/{project_id}/outcome", response_model=ApiResponse[dict[str, Any]])
async def update_project_outcome(
    project_id: int,
    payload: UpdateOutcomeRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    proj = db.get(DictProject, project_id)
    if not proj or proj.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")
    if payload.bid_outcome not in ("in_progress", "won", "lost_competitor", "ignored"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的定标结果状态")

    old_outcome = proj.bid_outcome
    proj.bid_outcome = payload.bid_outcome
    if payload.stage:
        proj.stage = payload.stage
    if payload.health_status:
        proj.health_status = payload.health_status
    if payload.health_reason is not None:
        proj.health_reason = payload.health_reason
    if payload.contract_amount_wan is not None:
        proj.contract_amount_wan = Decimal(str(payload.contract_amount_wan))
    if payload.competitor_name is not None:
        proj.competitor_name = payload.competitor_name
    if payload.revenue_month:
        proj.revenue_month = payload.revenue_month
    if payload.bid_outcome != "in_progress" and not proj.outcome_date:
        proj.outcome_date = datetime.utcnow()
    proj.last_followup_at = datetime.utcnow()
    db.commit()

    write_audit_log(
        db,
        action="update",
        resource_type="dict_project",
        resource_id=str(proj.id),
        detail={"old_outcome": old_outcome, "new_outcome": proj.bid_outcome, "competitor": proj.competitor_name},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": proj.id, "bid_outcome": proj.bid_outcome},
        request_id=getattr(request.state, "request_id", ""),
    )


class CreateWeeklyUpdateRequest(BaseModel):
    week_label: str
    progress_summary: str
    next_week_plan: str = ""
    risks_or_blockers: str = ""
    health_snapshot: str = "green"


@router.post("/{project_id}/weekly-updates", response_model=ApiResponse[dict[str, Any]])
async def add_weekly_update(
    project_id: int,
    payload: CreateWeeklyUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    proj = db.get(DictProject, project_id)
    if not proj or proj.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")

    upd = ProjectWeeklyUpdate(
        project_id=proj.id,
        week_label=payload.week_label.strip(),
        progress_summary=payload.progress_summary.strip(),
        next_week_plan=payload.next_week_plan.strip(),
        risks_or_blockers=payload.risks_or_blockers.strip(),
        health_snapshot=payload.health_snapshot,
        author_id=current_user.id,
        author_name=current_user.display_name,
    )
    proj.health_status = payload.health_snapshot
    proj.last_followup_at = datetime.utcnow()
    db.add(upd)
    db.commit()
    db.refresh(upd)

    write_audit_log(
        db,
        action="create",
        resource_type="project_weekly_update",
        resource_id=str(upd.id),
        detail={"project_id": proj.id, "week_label": upd.week_label, "health": upd.health_snapshot},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": upd.id, "week_label": upd.week_label},
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdateCityPolicyRequest(BaseModel):
    policy_name: str | None = None
    count_share_weight: float
    amount_share_weight: float
    target_count_share: float
    target_amount_share: float
    exclude_ignored: bool = True
    base_score: float = 100.0
    bonus_cap: float = 120.0


@router.put("/scoring-policy", response_model=ApiResponse[dict[str, Any]])
async def update_city_scoring_policy(
    payload: UpdateCityPolicyRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("opportunity:manage_scope")),
) -> ApiResponse[dict[str, Any]]:
    policy = _get_active_policy(db)
    if not policy:
        policy = CityScoringPolicy(
            policy_code="CITY_DICT_2026_STD",
            policy_name=payload.policy_name or "市公司政企 DICT 份额考核口径",
        )
        db.add(policy)

    if payload.policy_name:
        policy.policy_name = payload.policy_name
    policy.count_share_weight = Decimal(str(payload.count_share_weight))
    policy.amount_share_weight = Decimal(str(payload.amount_share_weight))
    policy.target_count_share = Decimal(str(payload.target_count_share))
    policy.target_amount_share = Decimal(str(payload.target_amount_share))
    policy.exclude_ignored = payload.exclude_ignored
    policy.base_score = Decimal(str(payload.base_score))
    policy.bonus_cap = Decimal(str(payload.bonus_cap))
    policy.updated_by = current_user.id
    db.commit()
    db.refresh(policy)

    write_audit_log(
        db,
        action="update",
        resource_type="city_scoring_policy",
        resource_id=str(policy.id),
        detail=payload.model_dump(),
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": policy.id, "policy_name": policy.policy_name},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/{project_id}/dict4-detail", response_model=ApiResponse[dict[str, Any]])
async def get_project_dict4_detail(
    project_id: int,
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """返回该项目在 DICT4.0 中同步留存的完整原始数据（列表、抬头、流程、节点）"""
    proj = db.get(DictProject, project_id)
    if not proj or proj.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")
    return ApiResponse(
        data={
            "id": proj.id,
            "project_code": proj.project_code,
            "unique_project_inst_id": proj.unique_project_inst_id,
            "name": proj.name,
            "dict4_synced_at": proj.dict4_synced_at.isoformat() if proj.dict4_synced_at else None,
            "list_json": proj.dict4_list_json,
            "title_json": proj.dict4_title_json,
            "process_json": proj.dict4_process_json,
            "nodes_json": proj.dict4_nodes_json,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


def _extract_name_keywords(name: str) -> list[str]:
    """从项目名称提取 2~4 字中文或英文关键词，用于关联行业动态与类似项目招标"""
    stop = {"平武", "平武县", "绵阳", "绵阳市", "项目", "建设", "采购", "服务", "系统", "平台", "有限公司", "工程"}
    tokens: list[str] = []
    # 按常见词根扫描
    domain_hints = [
        "智慧", "政务", "云", "视频", "监控", "安防", "教育", "医疗", "医院", "卫健",
        "水利", "应急", "交通", "林业", "农业", "环保", "雪亮", "数据", "网络", "专线",
        "物联网", "5G", "算力", "机房", "信息化", "数字化", "校园", "文旅", "公安", "消防",
    ]
    for h in domain_hints:
        if h in (name or "") and h not in stop:
            tokens.append(h)
    return tokens[:5]


@router.get("/{project_id}/detail", response_model=ApiResponse[dict[str, Any]])
async def get_project_full_detail(
    project_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """
    项目综合详情：
    1. 项目基础信息与进度
    2. 日志情况（审计操作日志 + 每周进展动态 + 客户/商机跟进记录）
    3. 关联的行业动态（PolicySignal）
    4. 类似项目招标动态（同类行业/关键词的招标线索、商机与项目）
    5. DICT4.0 原始详情数据
    """
    proj = db.get(DictProject, project_id)
    if not proj or proj.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")

    scoped_ids = get_scoped_customer_ids(db, current_user)
    if scoped_ids is not None and proj.customer_id not in scoped_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权查看该项目")

    opp = db.get(Opportunity, proj.opportunity_id) if proj.opportunity_id else None
    cust = db.get(CustomerOrg, proj.customer_id) if proj.customer_id else None
    is_a = is_customer_a_grade(cust.tags, cust.industry) if cust else False
    focus_meta = compute_focus_meta(proj.focus_until, is_a)

    opp_code = opp.opportunity_code if opp else proj.project_code
    if not opp:
        for raw in (proj.dict4_list_json, proj.dict4_title_json):
            if isinstance(raw, dict):
                for k in ("oppCode", "opportunityCode", "businessCode", "projCode"):
                    v = raw.get(k)
                    if isinstance(v, str) and v.strip():
                        opp_code = v.strip()
                        break

    # 1) 汇总日志情况：项目周报 + 审计日志 + 商机/客户跟进
    logs: list[dict[str, Any]] = []

    weekly_rows = db.execute(
        select(ProjectWeeklyUpdate)
        .where(ProjectWeeklyUpdate.project_id == proj.id)
        .order_by(desc(ProjectWeeklyUpdate.id))
        .limit(20)
    ).scalars().all()
    for u in weekly_rows:
        logs.append(
            {
                "id": f"weekly-{u.id}",
                "log_type": "weekly_update",
                "log_type_label": "周进展动态",
                "title": f"{u.week_label} 进展填报",
                "content": u.progress_summary,
                "extra": f"下周：{u.next_week_plan}" if u.next_week_plan else "",
                "risk": u.risks_or_blockers or "",
                "actor": u.author_name or "系统",
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
        )

    audit_rows = db.execute(
        select(AuditLog)
        .where(
            AuditLog.resource_type.in_(["dict_project", "project", "project_weekly_update"]),
            AuditLog.resource_id == str(proj.id),
        )
        .order_by(desc(AuditLog.id))
        .limit(20)
    ).scalars().all()
    action_labels = {
        "create": "创建项目",
        "update": "状态/定标变更",
        "focus_update": "重点跟进调整",
        "sync": "DICT4.0 数据同步",
    }
    for a in audit_rows:
        detail_str = ""
        if isinstance(a.detail_json, dict) and a.detail_json:
            detail_str = " · ".join(f"{k}: {v}" for k, v in list(a.detail_json.items())[:4])
        logs.append(
            {
                "id": f"audit-{a.id}",
                "log_type": "audit_log",
                "log_type_label": "操作日志",
                "title": action_labels.get(a.action, f"操作：{a.action}"),
                "content": detail_str or f"资源 {a.resource_type}#{a.resource_id} ({a.result})",
                "extra": "",
                "risk": "",
                "actor": a.username or "system",
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
        )

    if proj.opportunity_id:
        opp_fus = db.execute(
            select(OpportunityFollowup)
            .where(OpportunityFollowup.opportunity_id == proj.opportunity_id)
            .order_by(desc(OpportunityFollowup.id))
            .limit(10)
        ).scalars().all()
        for f in opp_fus:
            logs.append(
                {
                    "id": f"oppfu-{f.id}",
                    "log_type": "opportunity_followup",
                    "log_type_label": "商机跟进",
                    "title": f"商机跟进（{f.followup_type}）",
                    "content": f.content,
                    "extra": "",
                    "risk": "",
                    "actor": f"用户#{f.author_id}" if f.author_id else "业务人员",
                    "created_at": f.created_at.isoformat() if f.created_at else None,
                }
            )

    if proj.customer_id:
        cust_fus = db.execute(
            select(CustomerFollowup)
            .where(CustomerFollowup.customer_id == proj.customer_id)
            .order_by(desc(CustomerFollowup.followed_at))
            .limit(10)
        ).scalars().all()
        for cf in cust_fus:
            logs.append(
                {
                    "id": f"custfu-{cf.id}",
                    "log_type": "customer_followup",
                    "log_type_label": "客户拜访",
                    "title": f"客户拜访{f' · {cf.contact_name}' if cf.contact_name else ''}",
                    "content": cf.content,
                    "extra": f"下一步：{cf.next_plan}" if cf.next_plan else "",
                    "risk": "",
                    "actor": cf.author_name or "客户经理",
                    "created_at": (cf.followed_at or cf.created_at).isoformat()
                    if (cf.followed_at or cf.created_at)
                    else None,
                }
            )

    logs.sort(key=lambda x: x["created_at"] or "", reverse=True)

    # 2) 关联行业动态（PolicySignal）
    keywords = _extract_name_keywords(proj.name)
    signal_conds = []
    if proj.industry:
        signal_conds.append(PolicySignal.industry == proj.industry)
        signal_conds.append(PolicySignal.title.like(f"%{proj.industry}%"))
    if proj.region:
        signal_conds.append(PolicySignal.region == proj.region)
    for kw in keywords:
        signal_conds.append(PolicySignal.title.like(f"%{kw}%"))

    sig_stmt = select(PolicySignal).order_by(desc(PolicySignal.published_at), desc(PolicySignal.id)).limit(10)
    if signal_conds:
        matched_signals = db.execute(sig_stmt.where(or_(*signal_conds))).scalars().all()
    else:
        matched_signals = db.execute(sig_stmt).scalars().all()
    if not matched_signals:
        matched_signals = db.execute(sig_stmt).scalars().all()

    industry_signals = [
        {
            "id": s.id,
            "title": s.title,
            "signal_type": s.signal_type,
            "source_name": s.source_name,
            "source_url": s.source_url,
            "region": s.region,
            "industry": s.industry,
            "department": s.department,
            "summary": s.summary or "",
            "alert_level": s.alert_level,
            "published_at": s.published_at.isoformat() if s.published_at else None,
            "collected_at": s.collected_at.isoformat() if s.collected_at else None,
        }
        for s in matched_signals
    ]

    # 3) 类似项目招标动态（同类商机 + 同类项目 + 招标类动态）
    similar_biddings: list[dict[str, Any]] = []

    opp_conds = []
    if proj.industry:
        opp_conds.append(Opportunity.industry == proj.industry)
    for kw in keywords:
        opp_conds.append(Opportunity.name.like(f"%{kw}%"))

    sim_opp_stmt = (
        select(Opportunity)
        .where(Opportunity.is_deleted == False)  # noqa: E712
        .order_by(desc(Opportunity.id))
        .limit(8)
    )
    if proj.opportunity_id:
        sim_opp_stmt = sim_opp_stmt.where(Opportunity.id != proj.opportunity_id)
    sim_opps = (
        db.execute(sim_opp_stmt.where(or_(*opp_conds))).scalars().all()
        if opp_conds
        else db.execute(sim_opp_stmt).scalars().all()
    )
    for o in sim_opps:
        similar_biddings.append(
            {
                "id": f"opp-{o.id}",
                "source": "商机线索",
                "code": o.opportunity_code,
                "name": o.name,
                "customer_name": o.customer_name,
                "region": o.region,
                "industry": o.industry,
                "amount_wan": float(o.budget_amount_wan) if o.budget_amount_wan is not None else None,
                "budget_clue": o.budget_clue,
                "status_label": o.status,
                "source_url": o.source_url,
                "updated_at": o.updated_at.isoformat() if o.updated_at else None,
            }
        )

    proj_conds = []
    if proj.industry:
        proj_conds.append(DictProject.industry == proj.industry)
    for kw in keywords:
        proj_conds.append(DictProject.name.like(f"%{kw}%"))

    sim_proj_stmt = (
        select(DictProject)
        .where(DictProject.is_deleted == False, DictProject.id != proj.id)  # noqa: E712
        .order_by(desc(DictProject.id))
        .limit(8)
    )
    sim_projs = (
        db.execute(sim_proj_stmt.where(or_(*proj_conds))).scalars().all()
        if proj_conds
        else db.execute(sim_proj_stmt).scalars().all()
    )
    for sp in sim_projs:
        similar_biddings.append(
            {
                "id": f"proj-{sp.id}",
                "source": "同类项目",
                "code": sp.project_code,
                "name": sp.name,
                "customer_name": sp.customer_name,
                "region": sp.region,
                "industry": sp.industry,
                "amount_wan": float(sp.amount_wan),
                "budget_clue": f"{float(sp.amount_wan)} 万元",
                "status_label": sp.bid_outcome,
                "source_url": "",
                "updated_at": sp.updated_at.isoformat() if sp.updated_at else None,
            }
        )

    bidding_signals = db.execute(
        select(PolicySignal)
        .where(PolicySignal.signal_type.in_(["bidding", "tender", "procurement"]))
        .order_by(desc(PolicySignal.published_at), desc(PolicySignal.id))
        .limit(6)
    ).scalars().all()
    for bs in bidding_signals:
        similar_biddings.append(
            {
                "id": f"sig-{bs.id}",
                "source": "公开招标",
                "code": f"SIG-{bs.id}",
                "name": bs.title,
                "customer_name": bs.department or bs.source_name,
                "region": bs.region,
                "industry": bs.industry,
                "amount_wan": None,
                "budget_clue": bs.summary[:40] if bs.summary else "",
                "status_label": bs.alert_level,
                "source_url": bs.source_url,
                "updated_at": (bs.published_at or bs.collected_at).isoformat()
                if (bs.published_at or bs.collected_at)
                else None,
            }
        )

    return ApiResponse(
        data={
            "project": {
                "id": proj.id,
                "project_code": proj.project_code,
                "opportunity_code": opp_code,
                "unique_project_inst_id": proj.unique_project_inst_id,
                "name": proj.name,
                "customer_id": proj.customer_id,
                "customer_name": proj.customer_name,
                "region": proj.region,
                "industry": proj.industry,
                "amount_wan": float(proj.amount_wan),
                "contract_amount_wan": float(proj.contract_amount_wan)
                if proj.contract_amount_wan is not None
                else None,
                "stage": proj.stage,
                "health_status": proj.health_status,
                "health_reason": proj.health_reason,
                "bid_outcome": proj.bid_outcome,
                "competitor_name": proj.competitor_name,
                "owner_name": proj.owner_name,
                "solution_manager_name": proj.solution_manager_name,
                "last_followup_at": proj.last_followup_at.isoformat()
                if proj.last_followup_at
                else None,
                **focus_meta,
            },
            "logs": logs,
            "industry_signals": industry_signals,
            "similar_biddings": similar_biddings,
            "dict4": {
                "unique_project_inst_id": proj.unique_project_inst_id,
                "dict4_synced_at": proj.dict4_synced_at.isoformat()
                if proj.dict4_synced_at
                else None,
                "list_json": proj.dict4_list_json,
                "title_json": proj.dict4_title_json,
                "process_json": proj.dict4_process_json,
                "nodes_json": proj.dict4_nodes_json,
            },
        },
        request_id=getattr(request.state, "request_id", ""),
    )
