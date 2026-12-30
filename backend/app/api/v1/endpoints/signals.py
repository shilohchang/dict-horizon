from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user
from app.models.entities import CustomerOrg, RawDocument
from app.plugins.manager import plugin_manager
from app.schemas.common import ApiResponse

router = APIRouter(prefix="/signals", tags=["Industry News & Signals"])


@router.get("/news", response_model=ApiResponse[dict[str, Any]])
async def list_industry_news(
    request: Request,
    q: str = Query(default=""),
    industry: str = Query(default=""),
    only_high_value: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """查询已采集的绵阳行业新闻及其提取的集团单位、商机线索与 DICT 业务推荐"""
    docs = db.execute(
        select(RawDocument)
        .where(RawDocument.source_type == "news")
        .order_by(desc(RawDocument.published_at), desc(RawDocument.id))
    ).scalars().all()

    kw = q.strip().lower()
    items: list[dict[str, Any]] = []
    all_mentioned_orgs: set[str] = set()

    for doc in docs:
        meta = doc.metadata_json if isinstance(doc.metadata_json, dict) else {}
        extracted = meta.get("extracted") or {}
        orgs = list(extracted.get("mentioned_orgs") or [])
        clues = list(extracted.get("opportunity_clues") or [])
        recs = list(extracted.get("business_recommendations") or [])
        value_score = int(extracted.get("opportunity_value_score") or 40)
        matches = list(meta.get("matched_opportunities") or [])

        if only_high_value and value_score < 65:
            continue
        if industry.strip() and doc.industry != industry.strip():
            continue
        if kw:
            hay = " ".join(
                [
                    doc.title or "",
                    doc.industry or "",
                    " ".join(orgs),
                    " ".join(clues),
                    " ".join(str(r.get("product") or "") for r in recs),
                ]
            ).lower()
            if kw not in hay:
                continue

        for o in orgs[:5]:
            all_mentioned_orgs.add(o)

        items.append(
            {
                "id": doc.id,
                "title": doc.title,
                "source_url": doc.source_url,
                "source_name": str(extracted.get("trading_source") or "腾讯新闻·绵阳频道"),
                "published_at": doc.published_at.isoformat() if doc.published_at else None,
                "collected_at": doc.collected_at.isoformat() if doc.collected_at else None,
                "region": doc.region,
                "industry": doc.industry,
                "summary": str(extracted.get("summary") or ""),
                "mentioned_orgs": orgs,
                "matched_crm_customers": [],
                "opportunity_clues": clues,
                "business_recommendations": recs,
                "opportunity_value_score": value_score,
                "matched_opportunities": matches,
            }
        )

    # 将提取出的集团名称与系统 5,500+ 集团客户库做精准/模糊关联
    if all_mentioned_orgs:
        org_filters = [CustomerOrg.name.like(f"%{o[:10]}%") for o in list(all_mentioned_orgs)[:30]]
        crm_hits = db.execute(
            select(CustomerOrg.id, CustomerOrg.name, CustomerOrg.industry, CustomerOrg.region)
            .where(or_(*org_filters))
            .limit(80)
        ).all()
        for it in items:
            matched_crm: list[dict[str, Any]] = []
            seen_ids: set[int] = set()
            for mo in it["mentioned_orgs"]:
                short = mo.replace("四川省", "").replace("绵阳市", "")
                for c in crm_hits:
                    if c.id in seen_ids:
                        continue
                    if short and (short in c.name or c.name in mo):
                        seen_ids.add(c.id)
                        matched_crm.append(
                            {
                                "id": c.id,
                                "name": c.name,
                                "industry": c.industry,
                                "region": c.region,
                            }
                        )
                        if len(matched_crm) >= 4:
                            break
            it["matched_crm_customers"] = matched_crm

    items.sort(
        key=lambda x: (x["opportunity_value_score"], x["published_at"] or "", x["id"]),
        reverse=True,
    )
    total = len(items)
    start = (page - 1) * page_size
    page_items = items[start : start + page_size]

    industries = sorted({it["industry"] for it in items if it["industry"]})
    return ApiResponse(
        data={
            "items": page_items,
            "total": total,
            "high_value_count": sum(1 for it in items if it["opportunity_value_score"] >= 65),
            "orgs_extracted_total": sum(len(it["mentioned_orgs"]) for it in items),
            "industries": industries,
            "page": page,
            "page_size": page_size,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class TriggerNewsCrawlRequest(BaseModel):
    keyword: str = ""
    max_items: int = 15


@router.post("/news/crawl", response_model=ApiResponse[dict[str, Any]])
async def trigger_mianyang_news_crawl(
    payload: TriggerNewsCrawlRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """通过标准插件 qq_mianyang_news 立即抓取腾讯新闻绵阳频道并提取集团/商机/业务推荐"""
    run = plugin_manager.run_plugin(
        db,
        "qq_mianyang_news",
        override_config={
            "keyword": payload.keyword.strip(),
            "max_items": max(1, min(30, payload.max_items)),
        },
        trigger_mode="manual",
        user=current_user,
    )
    return ApiResponse(
        data={
            "id": run.id,
            "status": run.status,
            "summary": run.summary,
            "detail": run.detail_json or {},
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
