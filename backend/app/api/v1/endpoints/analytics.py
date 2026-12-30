from collections import defaultdict
import re
from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.v1.endpoints.projects import _get_active_policy, compute_share_and_city_score
from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, get_scoped_customer_ids
from app.models.entities import (
    CustomerContact,
    CustomerFollowup,
    CustomerOrg,
    DictProject,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/analytics", tags=["Data Analytics & NL Criteria"])


def parse_nl_criteria(nl_query: str) -> dict[str, Any]:
    """
    自然语言统计口径解析器（演示模式采用规则+语义匹配，后期可无缝切至 llama.cpp JSON 输出）
    支持解析：区域、行业、统计粒度（月/季/年）、特定季度/年份、金额门槛、是否剔除忽略项目。
    """
    q = (nl_query or "").strip()
    criteria: dict[str, Any] = {
        "raw_query": q,
        "granularity": "monthly",  # monthly / quarterly / yearly
        "region": None,
        "industry": None,
        "year": None,
        "quarter": None,
        "min_amount_wan": None,
        "exclude_ignored": None,
        "applied_rules": [],
    }
    if not q:
        return criteria

    # 1. 时间粒度
    if any(k in q for k in ("年度", "按年", "全年")):
        criteria["granularity"] = "yearly"
        criteria["applied_rules"].append("时间粒度调整为：年度汇总")
    elif any(k in q for k in ("季度", "按季", "Q1", "Q2", "Q3", "Q4", "一季度", "二季度", "三季度", "四季度")):
        criteria["granularity"] = "quarterly"
        criteria["applied_rules"].append("时间粒度调整为：季度汇总")
    elif any(k in q for k in ("月度", "按月", "每月")):
        criteria["granularity"] = "monthly"
        criteria["applied_rules"].append("时间粒度调整为：月度汇总")

    # 2. 年份与具体季度
    year_match = re.search(r"(202\d)", q)
    if year_match:
        criteria["year"] = year_match.group(1)
        criteria["applied_rules"].append(f"统计年份：{criteria['year']} 年")

    quarter_map = {
        "Q1": 1, "一季度": 1, "第一季度": 1,
        "Q2": 2, "二季度": 2, "第二季度": 2,
        "Q3": 3, "三季度": 3, "第三季度": 3,
        "Q4": 4, "四季度": 4, "第四季度": 4,
    }
    for token, qnum in quarter_map.items():
        if token in q:
            criteria["quarter"] = qnum
            criteria["applied_rules"].append(f"限定季度：第 {qnum} 季度")
            break

    # 3. 区域（支持“按XX统计/区域XX”动态提取）
    reg_match = re.search(r"(?:区域|地区|按)([\u4e00-\u9fa5]{2,6}?)(?:统计|区|县|市|项目|收入|份额)", q)
    if reg_match:
        cand = reg_match.group(1)
        if cand not in ("月度", "季度", "年度", "月份", "行业", "客户"):
            criteria["region"] = cand
            criteria["applied_rules"].append(f"限定区域：{cand}")

    # 4. 行业
    for ind in ("农业文旅", "融合创新", "党政", "商业客户", "数字政府", "智慧交通", "智慧医疗", "智慧水务"):
        if ind in q:
            criteria["industry"] = ind
            criteria["applied_rules"].append(f"限定行业：{ind}")
            break

    # 5. 金额门槛 / 大项目
    amt_match = re.search(r"(\d+(?:\.\d+)?)\s*万", q)
    if amt_match:
        criteria["min_amount_wan"] = float(amt_match.group(1))
        criteria["applied_rules"].append(f"金额门槛：≥ {criteria['min_amount_wan']} 万元")
    elif "大项目" in q or "重大项目" in q:
        criteria["min_amount_wan"] = 800.0
        criteria["applied_rules"].append("识别“大项目”口径：金额 ≥ 800 万元")

    # 6. 忽略项目口径
    if any(k in q for k in ("包含忽略", "含忽略", "算上忽略", "不排除忽略")):
        criteria["exclude_ignored"] = False
        criteria["applied_rules"].append("份额口径调整为：分母包含“忽略”项目")
    elif any(k in q for k in ("排除忽略", "剔除忽略", "不算忽略")):
        criteria["exclude_ignored"] = True
        criteria["applied_rules"].append("份额口径调整为：分母剔除“忽略”项目（市公司标准口径）")

    return criteria


def _month_to_quarter(rev_month: str) -> tuple[str, int]:
    try:
        year_s, month_s = rev_month.split("-")
        q = (int(month_s) - 1) // 3 + 1
        return f"{year_s}-Q{q}", q
    except Exception:  # noqa: BLE001
        return "2026-Q4", 4


class AnalyticsQueryRequest(BaseModel):
    nl_query: str = ""
    granularity: str | None = None  # monthly / quarterly / yearly
    region: str | None = None
    industry: str | None = None
    min_amount_wan: float | None = None
    exclude_ignored: bool | None = None


@router.post("/overview", response_model=ApiResponse[dict[str, Any]])
async def analytics_overview(
    payload: AnalyticsQueryRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    parsed = parse_nl_criteria(payload.nl_query)

    # 显式参数优先，其次自然语言解析结果
    granularity = payload.granularity or parsed["granularity"] or "monthly"
    region = payload.region or parsed["region"]
    industry = payload.industry or parsed["industry"]
    min_amount = payload.min_amount_wan if payload.min_amount_wan is not None else parsed["min_amount_wan"]
    exclude_ignored = (
        payload.exclude_ignored
        if payload.exclude_ignored is not None
        else parsed["exclude_ignored"]
    )
    year_filter = parsed["year"]
    quarter_filter = parsed["quarter"]

    scoped_ids = get_scoped_customer_ids(db, current_user)
    proj_stmt = select(DictProject).where(DictProject.is_deleted == False)  # noqa: E712
    cust_stmt = select(CustomerOrg)
    if scoped_ids is not None:
        if not scoped_ids:
            proj_stmt = proj_stmt.where(DictProject.id == -1)
            cust_stmt = cust_stmt.where(CustomerOrg.id == -1)
        else:
            proj_stmt = proj_stmt.where(DictProject.customer_id.in_(scoped_ids))
            cust_stmt = cust_stmt.where(CustomerOrg.id.in_(scoped_ids))

    all_projects = db.execute(proj_stmt).scalars().all()
    customers = db.execute(cust_stmt).scalars().all()

    filtered_projects: list[DictProject] = []
    for p in all_projects:
        if region and p.region != region:
            continue
        if industry and p.industry != industry:
            continue
        if min_amount is not None and float(p.amount_wan or 0) < min_amount:
            continue
        rev_month = p.revenue_month or "2026-12"
        if year_filter and not rev_month.startswith(year_filter):
            continue
        if quarter_filter is not None:
            _, qnum = _month_to_quarter(rev_month)
            if qnum != quarter_filter:
                continue
        filtered_projects.append(p)

    # 1. 月度 / 季度 / 年度收入汇总
    monthly_map: dict[str, dict[str, float]] = defaultdict(lambda: {"won_wan": 0.0, "pipeline_wan": 0.0, "lost_wan": 0.0})
    quarterly_map: dict[str, dict[str, float]] = defaultdict(lambda: {"won_wan": 0.0, "pipeline_wan": 0.0, "lost_wan": 0.0})
    yearly_map: dict[str, dict[str, float]] = defaultdict(lambda: {"won_wan": 0.0, "pipeline_wan": 0.0, "lost_wan": 0.0})

    for p in filtered_projects:
        mkey = p.revenue_month or "2026-12"
        qkey, _ = _month_to_quarter(mkey)
        ykey = mkey[:4]
        amt = float(p.contract_amount_wan or p.amount_wan or 0) if p.bid_outcome == "won" else float(p.amount_wan or 0)

        for bucket_map, key in ((monthly_map, mkey), (quarterly_map, qkey), (yearly_map, ykey)):
            if p.bid_outcome == "won":
                bucket_map[key]["won_wan"] += amt
            elif p.bid_outcome == "in_progress":
                bucket_map[key]["pipeline_wan"] += amt
            elif p.bid_outcome == "lost_competitor":
                bucket_map[key]["lost_wan"] += amt

    def _to_series(bmap: dict[str, dict[str, float]]) -> list[dict[str, Any]]:
        return [
            {
                "period": k,
                "won_wan": round(v["won_wan"], 2),
                "pipeline_wan": round(v["pipeline_wan"], 2),
                "lost_wan": round(v["lost_wan"], 2),
            }
            for k, v in sorted(bmap.items())
        ]

    # 2. 市公司份额与口径得分
    policy = _get_active_policy(db)
    share_summary = compute_share_and_city_score(
        filtered_projects,
        policy,
        exclude_ignored_override=exclude_ignored,
    )

    # 3. 基于客户项目开展情况的“爆出大项目可能性”分析（聚焦有在途/历史项目的重点集团，避免全表 N+1）
    active_cids = list({p.customer_id for p in all_projects if p.customer_id})
    candidate_customers = [
        c
        for c in customers
        if c.id in active_cids
        and (not region or c.region == region)
        and (not industry or c.industry == industry)
    ]
    cand_ids = [c.id for c in candidate_customers]
    contacts_all = (
        db.execute(
            select(CustomerContact).where(CustomerContact.customer_id.in_(cand_ids))
        ).scalars().all()
        if cand_ids
        else []
    )
    followups_all = (
        db.execute(
            select(CustomerFollowup).where(CustomerFollowup.customer_id.in_(cand_ids))
        ).scalars().all()
        if cand_ids
        else []
    )
    contacts_map: dict[int, list[CustomerContact]] = defaultdict(list)
    for ct in contacts_all:
        contacts_map[ct.customer_id].append(ct)
    fu_count_map: dict[int, int] = defaultdict(int)
    for fu in followups_all:
        fu_count_map[fu.customer_id] += 1

    big_project_insights: list[dict[str, Any]] = []
    for c in candidate_customers:
        c_projs = [p for p in all_projects if p.customer_id == c.id]
        contacts = contacts_map.get(c.id, [])
        fu_count = fu_count_map.get(c.id, 0)

        has_tier1 = any(ct.tier_13n == "1" for ct in contacts)
        strong_rel = sum(1 for ct in contacts if ct.relationship_level == "strong")
        won_amt = sum(float(p.contract_amount_wan or p.amount_wan or 0) for p in c_projs if p.bid_outcome == "won")
        active_amt = sum(float(p.amount_wan or 0) for p in c_projs if p.bid_outcome == "in_progress")

        score = 35
        drivers: list[str] = []
        if has_tier1:
            score += 15
            drivers.append("已覆盖 13N 体系 1 号关键决策人")
        if strong_rel >= 2:
            score += 15
            drivers.append(f"强关系关键联系人达 {strong_rel} 位")
        if won_amt >= 800:
            score += 15
            drivers.append(f"历史中标存量达 {round(won_amt, 0)} 万元，具备二期扩容基础")
        if active_amt >= 1000:
            score += 15
            drivers.append(f"当前在途商机/项目达 {round(active_amt, 0)} 万元，处于大单孵化期")
        elif len(c_projs) >= 2:
            score += 12
            drivers.append(f"持续开展 {len(c_projs)} 个 DICT 项目，客户粘性强")
        if fu_count >= 1:
            score += 5
            drivers.append(f"近期保持高频拜访跟进（{fu_count} 次记录）")

        score = min(score, 98)
        level = "极高" if score >= 85 else ("高" if score >= 70 else ("中" if score >= 55 else "低"))
        suggestion = (
            "建议三级/四级经理带队高层拜访，联合解方经理提前锁定二期技术架构与预算口径"
            if score >= 80
            else "建议客户经理补齐 13N 关键人覆盖并持续跟踪采购动态"
        )
        big_project_insights.append(
            {
                "customer_id": c.id,
                "customer_name": c.name,
                "region": c.region,
                "industry": c.industry,
                "propensity_score": score,
                "propensity_level": level,
                "won_amount_wan": round(won_amt, 2),
                "active_pipeline_wan": round(active_amt, 2),
                "contact_count": len(contacts),
                "drivers": drivers or ["处于常规培育阶段"],
                "recommended_action": suggestion,
            }
        )

    big_project_insights.sort(key=lambda x: x["propensity_score"], reverse=True)
    big_project_insights = big_project_insights[:12]

    if payload.nl_query.strip():
        write_audit_log(
            db,
            action="analytics_nl_query",
            resource_type="analytics",
            detail={"nl_query": payload.nl_query, "applied_rules": parsed["applied_rules"]},
            user=current_user,
            request=request,
        )

    return ApiResponse(
        data={
            "effective_criteria": {
                "granularity": granularity,
                "region": region,
                "industry": industry,
                "year": year_filter,
                "quarter": quarter_filter,
                "min_amount_wan": min_amount,
                "exclude_ignored": share_summary["city_scoring"]["exclude_ignored"],
                "nl_query": payload.nl_query,
                "applied_rules": parsed["applied_rules"],
            },
            "revenue_summary": {
                "monthly": _to_series(monthly_map),
                "quarterly": _to_series(quarterly_map),
                "yearly": _to_series(yearly_map),
            },
            "share_summary": share_summary,
            "big_project_insights": big_project_insights,
            "matched_project_count": len(filtered_projects),
        },
        request_id=getattr(request.state, "request_id", ""),
    )
