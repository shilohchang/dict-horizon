from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import case, desc, func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, get_scoped_customer_ids
from app.models.entities import (
    CustomerContact,
    CustomerFollowup,
    CustomerOrg,
    DictProject,
    Opportunity,
    SysOrg,
    SysUser,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.api.v1.endpoints.focus import compute_focus_meta

router = APIRouter(prefix="/customers", tags=["Customers (13N & Followup)"])


def _ensure_customer_access(db: Session, user: AuthUser, customer_id: int) -> CustomerOrg:
    customer = db.get(CustomerOrg, customer_id)
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="客户不存在")
    scoped_ids = get_scoped_customer_ids(db, user)
    if scoped_ids is not None and customer.id not in scoped_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权访问非本人/本级管辖的集团单位")
    return customer


def _extract_grade(tags: list[str] | None, industry: str) -> str:
    for t in tags or []:
        if isinstance(t, str) and t.startswith("等级:"):
            return t.split(":", 1)[1].strip().upper()
    if industry and "级集团" in industry:
        return industry.replace("级集团", "").strip().upper()
    return ""


def _compute_customer_priority_score(
    *,
    grade: str,
    active_proj_count: int,
    active_opp_count: int,
    won_proj_count: int,
    pipeline_amount_wan: float,
    won_amount_wan: float,
    last_followup_at: datetime | None,
    now: datetime,
) -> tuple[float, dict[str, Any], str]:
    """
    依据《政企 DICT 项目商机管理办法》计算集团综合排序分：
    1. 级别分（第十五条客户重要程度系数：A类1.5 / B类1.2 / C,D类1.0）
    2. 有项目/在途商机加分
    3. 项目金额规模分（第十五条预算分档：≥1000万 / 300-1000万 / 50-300万 / 0-50万）
    4. 长期未跟进打卡催办分（第十八、十九、二十五条：A/B级周拜访&30天低活性预警，C级双周&60天，D级月拜访&60天）
    """
    g = (grade or "").upper()
    has_active = (active_proj_count > 0) or (active_opp_count > 0)

    # 1) 级别分（满分 24）
    grade_score_map = {
        "A1": 24.0,
        "A2": 22.0,
        "A": 22.0,
        "B1": 18.0,
        "B2": 16.0,
        "B3": 14.0,
        "B": 15.0,
        "C1": 10.0,
        "C2": 8.0,
        "C": 9.0,
        "D": 4.0,
        "E": 2.0,
        "X": 2.0,
    }
    grade_score = grade_score_map.get(g, 3.0)

    # 2) 有项目/在途商机分（满分 35）
    if has_active:
        project_score = min(35.0, 25.0 + max(0, active_proj_count + active_opp_count - 1) * 3.0)
    elif won_proj_count > 0:
        project_score = 10.0
    else:
        project_score = 0.0

    # 3) 项目金额分（满分 25，严格按 3.0 办法第十五条预算分档线性折算）
    amt = max(pipeline_amount_wan, won_amount_wan * 0.6)
    if amt >= 1000:
        amount_score = 25.0
    elif amt >= 300:
        amount_score = 16.0 + (amt - 300.0) / 700.0 * 9.0
    elif amt >= 50:
        amount_score = 8.0 + (amt - 50.0) / 250.0 * 8.0
    elif amt > 0:
        amount_score = 2.0 + (amt / 50.0) * 6.0
    else:
        amount_score = 0.0

    # 4) 长期未跟进打卡催办分（满分 20）
    days_since = (now - last_followup_at).days if last_followup_at else None
    is_ab = g.startswith("A") or g.startswith("B")
    is_c = g.startswith("C")

    visit_cycle_days = 7 if is_ab else (14 if is_c else 30)
    warn_days = 30 if is_ab else 60

    followup_score = 0.0
    followup_alert = ""
    if has_active:
        if days_since is None or days_since >= warn_days:
            followup_score = 20.0
            followup_alert = "超期未打卡" if days_since is not None else "从未打卡"
        elif days_since >= visit_cycle_days:
            followup_score = 12.0
            followup_alert = f"{days_since}天未打卡"
    elif is_ab:
        if days_since is None or days_since >= 30:
            followup_score = 8.0
            followup_alert = "重点待拜访"
        elif days_since >= 14:
            followup_score = 4.0

    total = round(grade_score + project_score + amount_score + followup_score, 1)
    breakdown = {
        "grade_score": round(grade_score, 1),
        "project_score": round(project_score, 1),
        "amount_score": round(amount_score, 1),
        "followup_score": round(followup_score, 1),
        "days_since_followup": days_since,
    }
    return total, breakdown, followup_alert


@router.get("", response_model=ApiResponse[dict[str, Any]])
async def list_customers(
    request: Request,
    q: str = Query(default="", description="按集团名称或集团编码检索"),
    region: str = Query(default=""),
    grade: str = Query(default="", description="如 A1/A2/B1/B2/B3/A/B/C/D"),
    has_projects: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=48, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    scoped_ids = get_scoped_customer_ids(db, current_user)
    if scoped_ids is not None and not scoped_ids:
        return ApiResponse(
            data={"items": [], "total": 0, "page": page, "page_size": page_size},
            request_id=getattr(request.state, "request_id", ""),
        )

    filters = []
    if scoped_ids is not None:
        filters.append(CustomerOrg.id.in_(scoped_ids))
    if q.strip():
        like_pat = f"%{q.strip()}%"
        filters.append(
            or_(CustomerOrg.name.like(like_pat), CustomerOrg.group_code.like(like_pat))
        )
    if region.strip():
        filters.append(CustomerOrg.region == region.strip())
    if grade.strip():
        g = grade.strip().upper()
        if g in ("A", "B", "C"):
            filters.append(
                or_(
                    CustomerOrg.industry.like(f"{g}%级集团"),
                    CustomerOrg.notes.like(f"%等级：{g}%"),
                )
            )
        else:
            filters.append(
                or_(
                    CustomerOrg.industry == f"{g}级集团",
                    CustomerOrg.notes.like(f"%等级：{g} %"),
                    CustomerOrg.notes.like(f"%等级：{g}|%"),
                )
            )

    # 批量聚合项目、活跃商机与最近跟进打卡时间（避免 5,500+ 行 N+1）
    proj_stats_rows = db.execute(
        select(
            DictProject.customer_id,
            func.count(DictProject.id).label("proj_total"),
            func.sum(case((DictProject.bid_outcome == "in_progress", 1), else_=0)).label("active_proj"),
            func.sum(case((DictProject.bid_outcome == "won", 1), else_=0)).label("won_proj"),
            func.sum(
                case(
                    (
                        DictProject.bid_outcome == "won",
                        func.coalesce(DictProject.contract_amount_wan, DictProject.amount_wan, 0),
                    ),
                    else_=0,
                )
            ).label("won_amt"),
            func.sum(
                case(
                    (DictProject.bid_outcome == "in_progress", func.coalesce(DictProject.amount_wan, 0)),
                    else_=0,
                )
            ).label("pipe_amt"),
            func.max(DictProject.last_followup_at).label("proj_last_fu"),
        )
        .where(DictProject.is_deleted == False)  # noqa: E712
        .group_by(DictProject.customer_id)
    ).all()
    proj_stats: dict[int, Any] = {r.customer_id: r for r in proj_stats_rows}

    opp_stats_rows = db.execute(
        select(Opportunity.customer_id, func.count(Opportunity.id).label("active_opp"))
        .where(
            Opportunity.is_deleted == False,  # noqa: E712
            Opportunity.status.notin_(["won", "lost", "closed"]),
            Opportunity.customer_id.isnot(None),
        )
        .group_by(Opportunity.customer_id)
    ).all()
    opp_stats: dict[int, int] = {r.customer_id: int(r.active_opp or 0) for r in opp_stats_rows}

    fu_stats_rows = db.execute(
        select(
            CustomerFollowup.customer_id,
            func.max(CustomerFollowup.followed_at).label("cust_last_fu"),
        ).group_by(CustomerFollowup.customer_id)
    ).all()
    fu_stats: dict[int, datetime | None] = {r.customer_id: r.cust_last_fu for r in fu_stats_rows}

    if has_projects:
        active_cids = list(set(proj_stats.keys()) | set(opp_stats.keys()))
        if not active_cids:
            return ApiResponse(
                data={"items": [], "total": 0, "page": page, "page_size": page_size},
                request_id=getattr(request.state, "request_id", ""),
            )
        filters.append(CustomerOrg.id.in_(active_cids))

    # 拉取满足过滤条件的轻量集团字段并按 3.0 办法综合评分降序排序
    cand_rows = db.execute(
        select(
            CustomerOrg.id,
            CustomerOrg.group_code,
            CustomerOrg.name,
            CustomerOrg.org_type,
            CustomerOrg.region,
            CustomerOrg.industry,
            CustomerOrg.org_id,
            CustomerOrg.account_manager_id,
            CustomerOrg.tags,
            CustomerOrg.focus_until,
        ).where(*filters)
    ).all()

    now = datetime.utcnow()
    scored_rows: list[tuple[int, float, float, int, Any, dict[str, Any]]] = []
    for row in cand_rows:
        pstat = proj_stats.get(row.id)
        active_proj = int(pstat.active_proj or 0) if pstat else 0
        won_proj = int(pstat.won_proj or 0) if pstat else 0
        proj_total = int(pstat.proj_total or 0) if pstat else 0
        won_amt = float(pstat.won_amt or 0) if pstat else 0.0
        pipe_amt = float(pstat.pipe_amt or 0) if pstat else 0.0
        active_opp = opp_stats.get(row.id, 0)

        fu_c = fu_stats.get(row.id)
        fu_p = pstat.proj_last_fu if pstat else None
        last_fu = max(fu_c, fu_p) if (fu_c and fu_p) else (fu_c or fu_p)

        grade_val = _extract_grade(row.tags, row.industry)
        focus_meta = compute_focus_meta(row.focus_until, grade_val.startswith("A"), now)
        score, breakdown, alert_label = _compute_customer_priority_score(
            grade=grade_val,
            active_proj_count=active_proj,
            active_opp_count=active_opp,
            won_proj_count=won_proj,
            pipeline_amount_wan=pipe_amt,
            won_amount_wan=won_amt,
            last_followup_at=last_fu,
            now=now,
        )
        scored_rows.append(
            (
                1 if focus_meta["is_focused"] else 0,
                score,
                pipe_amt + won_amt,
                -row.id,
                row,
                {
                    "grade": grade_val,
                    "proj_total": proj_total,
                    "active_proj": active_proj,
                    "active_opp": active_opp,
                    "won_proj": won_proj,
                    "won_amt": round(won_amt, 2),
                    "pipe_amt": round(pipe_amt, 2),
                    "last_fu": last_fu,
                    "priority_score": score,
                    "score_breakdown": breakdown,
                    "followup_alert": alert_label,
                    **focus_meta,
                },
            )
        )

    scored_rows.sort(key=lambda x: (x[0], x[1], x[2], x[3]), reverse=True)
    total = len(scored_rows)
    start = (page - 1) * page_size
    page_slice = scored_rows[start : start + page_size]

    if not page_slice:
        return ApiResponse(
            data={"items": [], "total": total, "page": page, "page_size": page_size},
            request_id=getattr(request.state, "request_id", ""),
        )

    page_cids = [x[4].id for x in page_slice]
    am_ids = [x[4].account_manager_id for x in page_slice if x[4].account_manager_id]
    org_ids = [x[4].org_id for x in page_slice if x[4].org_id]

    users = (
        {
            u.id: u.display_name
            for u in db.execute(select(SysUser).where(SysUser.id.in_(am_ids))).scalars().all()
        }
        if am_ids
        else {}
    )
    orgs = (
        {
            o.id: o.org_name
            for o in db.execute(select(SysOrg).where(SysOrg.id.in_(org_ids))).scalars().all()
        }
        if org_ids
        else {}
    )
    contacts_all = db.execute(
        select(CustomerContact).where(CustomerContact.customer_id.in_(page_cids))
    ).scalars().all()
    contacts_by_cid: dict[int, list[CustomerContact]] = {}
    for ct in contacts_all:
        contacts_by_cid.setdefault(ct.customer_id, []).append(ct)

    items: list[dict[str, Any]] = []
    for _, _, _, _, row, meta in page_slice:
        contacts = contacts_by_cid.get(row.id, [])
        tier_counts = {"1": 0, "3": 0, "N": 0}
        for ct in contacts:
            tier_counts[ct.tier_13n if ct.tier_13n in tier_counts else "N"] += 1

        items.append(
            {
                "id": row.id,
                "group_code": row.group_code,
                "name": row.name,
                "grade": meta["grade"],
                "priority_score": meta["priority_score"],
                "score_breakdown": meta["score_breakdown"],
                "followup_alert": meta["followup_alert"],
                "is_focused": meta["is_focused"],
                "focus_until": meta["focus_until"],
                "focus_remaining_days": meta["focus_remaining_days"],
                "max_focus_days": meta["max_focus_days"],
                "org_type": row.org_type,
                "region": row.region,
                "industry": row.industry,
                "org_name": orgs.get(row.org_id, "") if row.org_id else "",
                "account_manager_id": row.account_manager_id,
                "account_manager_name": users.get(row.account_manager_id, "未分配")
                if row.account_manager_id
                else "未分配",
                "tags": row.tags or [],
                "contact_13n_summary": tier_counts,
                "contact_total": len(contacts),
                "project_total": meta["proj_total"],
                "active_project_count": meta["active_proj"],
                "has_active_opportunity": (meta["active_proj"] > 0 or meta["active_opp"] > 0),
                "won_project_count": meta["won_proj"],
                "won_amount_wan": meta["won_amt"],
                "pipeline_amount_wan": meta["pipe_amt"],
                "last_followup_at": meta["last_fu"].isoformat() if meta["last_fu"] else None,
                "last_followup_summary": "",
            }
        )

    return ApiResponse(
        data={
            "items": items,
            "total": total,
            "page": page,
            "page_size": page_size,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/{customer_id}", response_model=ApiResponse[dict[str, Any]])
async def get_customer_detail(
    customer_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    c = _ensure_customer_access(db, current_user, customer_id)
    am = db.get(SysUser, c.account_manager_id) if c.account_manager_id else None
    org = db.get(SysOrg, c.org_id) if c.org_id else None

    contacts = db.execute(
        select(CustomerContact)
        .where(CustomerContact.customer_id == c.id)
        .order_by(CustomerContact.tier_13n, CustomerContact.id)
    ).scalars().all()

    projects = db.execute(
        select(DictProject)
        .where(DictProject.customer_id == c.id, DictProject.is_deleted == False)  # noqa: E712
        .order_by(desc(DictProject.id))
    ).scalars().all()

    followups = db.execute(
        select(CustomerFollowup)
        .where(CustomerFollowup.customer_id == c.id)
        .order_by(desc(CustomerFollowup.followed_at))
        .limit(30)
    ).scalars().all()

    return ApiResponse(
        data={
            "customer": {
                "id": c.id,
                "group_code": c.group_code,
                "name": c.name,
                "org_type": c.org_type,
                "region": c.region,
                "industry": c.industry,
                "org_name": org.org_name if org else "",
                "account_manager_name": am.display_name if am else "未分配",
                "tags": c.tags or [],
                "notes": c.notes or "",
            },
            "contacts_13n": [
                {
                    "id": ct.id,
                    "tier_13n": ct.tier_13n,
                    "name": ct.name,
                    "title": ct.title,
                    "department": ct.department,
                    "phone": ct.phone,
                    "role_in_decision": ct.role_in_decision,
                    "relationship_level": ct.relationship_level,
                    "notes": ct.notes or "",
                }
                for ct in contacts
            ],
            "projects": [
                {
                    "id": p.id,
                    "project_code": p.project_code,
                    "name": p.name,
                    "amount_wan": float(p.amount_wan),
                    "contract_amount_wan": float(p.contract_amount_wan) if p.contract_amount_wan is not None else None,
                    "stage": p.stage,
                    "health_status": p.health_status,
                    "bid_outcome": p.bid_outcome,
                    "competitor_name": p.competitor_name,
                    "revenue_month": p.revenue_month,
                    "last_followup_at": p.last_followup_at.isoformat() if p.last_followup_at else None,
                }
                for p in projects
            ],
            "followups": [
                {
                    "id": f.id,
                    "author_name": f.author_name,
                    "contact_name": f.contact_name,
                    "followup_type": f.followup_type,
                    "content": f.content,
                    "next_plan": f.next_plan,
                    "followed_at": f.followed_at.isoformat() if f.followed_at else None,
                }
                for f in followups
            ],
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class CreateContactRequest(BaseModel):
    tier_13n: str = "N"
    name: str
    title: str = ""
    department: str = ""
    phone: str = ""
    role_in_decision: str = ""
    relationship_level: str = "medium"
    notes: str = ""


@router.post("/{customer_id}/contacts", response_model=ApiResponse[dict[str, Any]])
async def add_customer_contact(
    customer_id: int,
    payload: CreateContactRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    c = _ensure_customer_access(db, current_user, customer_id)
    tier = payload.tier_13n.upper()
    if tier not in ("1", "3", "N"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="13N 层级仅支持 1 / 3 / N")

    contact = CustomerContact(
        customer_id=c.id,
        tier_13n=tier,
        name=payload.name.strip(),
        title=payload.title.strip(),
        department=payload.department.strip(),
        phone=payload.phone.strip(),
        role_in_decision=payload.role_in_decision.strip(),
        relationship_level=payload.relationship_level,
        notes=payload.notes.strip(),
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)

    write_audit_log(
        db,
        action="create",
        resource_type="customer_contact",
        resource_id=str(contact.id),
        detail={"customer_id": c.id, "tier_13n": tier, "name": contact.name},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": contact.id, "tier_13n": contact.tier_13n, "name": contact.name},
        request_id=getattr(request.state, "request_id", ""),
    )


class CreateFollowupRequest(BaseModel):
    contact_name: str = ""
    followup_type: str = "visit"
    content: str
    next_plan: str = ""


@router.post("/{customer_id}/followups", response_model=ApiResponse[dict[str, Any]])
async def add_customer_followup(
    customer_id: int,
    payload: CreateFollowupRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    c = _ensure_customer_access(db, current_user, customer_id)
    fu = CustomerFollowup(
        customer_id=c.id,
        author_id=current_user.id,
        author_name=current_user.display_name,
        contact_name=payload.contact_name.strip(),
        followup_type=payload.followup_type,
        content=payload.content.strip(),
        next_plan=payload.next_plan.strip(),
        followed_at=datetime.utcnow(),
    )
    db.add(fu)
    db.commit()
    db.refresh(fu)

    write_audit_log(
        db,
        action="create",
        resource_type="customer_followup",
        resource_id=str(fu.id),
        detail={"customer_id": c.id, "contact_name": fu.contact_name},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": fu.id, "followed_at": fu.followed_at.isoformat()},
        request_id=getattr(request.state, "request_id", ""),
    )
