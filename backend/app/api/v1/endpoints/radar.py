from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user
from app.models.entities import DataSource, RawDocument, SystemTaskRun
from app.plugins.manager import plugin_manager
from app.schemas.common import ApiResponse
from app.services.sc_ggzyjy_crawler import (
    SC_GGZYJY_SOURCE_NAME,
    rematch_all_sc_ggzyjy_items,
)
from app.services.scheduler import get_scheduler_status

router = APIRouter(prefix="/radar/sc-ggzyjy", tags=["Radar (SC GGZYJY)"])


@router.get("/status", response_model=ApiResponse[dict[str, Any]])
async def get_sc_ggzyjy_status(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    source = db.execute(
        select(DataSource).where(DataSource.name == SC_GGZYJY_SOURCE_NAME)
    ).scalar_one_or_none()
    last_run = db.execute(
        select(SystemTaskRun)
        .where(SystemTaskRun.task_type == "sc_ggzyjy_crawl")
        .order_by(desc(SystemTaskRun.id))
        .limit(1)
    ).scalar_one_or_none()

    total_docs = 0
    matched_docs = 0
    if source:
        docs = db.execute(
            select(RawDocument.metadata_json).where(RawDocument.source_id == source.id)
        ).scalars().all()
        total_docs = len(docs)
        matched_docs = sum(
            1 for m in docs if isinstance(m, dict) and len(m.get("matched_opportunities") or []) > 0
        )

    return ApiResponse(
        data={
            "source_name": SC_GGZYJY_SOURCE_NAME,
            "scheduler": get_scheduler_status(),
            "total_stored": total_docs,
            "matched_stored": matched_docs,
            "last_run": {
                "id": last_run.id,
                "status": last_run.status,
                "trigger_mode": last_run.trigger_mode,
                "triggered_by": last_run.triggered_by,
                "summary": last_run.summary,
                "detail": last_run.detail_json or {},
                "started_at": last_run.started_at.isoformat() if last_run.started_at else None,
                "finished_at": last_run.finished_at.isoformat() if last_run.finished_at else None,
            }
            if last_run
            else None,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class TriggerCrawlRequest(BaseModel):
    days_back: int = 30
    max_items: int = 12
    keyword: str = ""


@router.post("/crawl", response_model=ApiResponse[dict[str, Any]])
async def trigger_sc_ggzyjy_crawl(
    payload: TriggerCrawlRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    days_back = max(1, min(180, payload.days_back))
    max_items = max(1, min(60, payload.max_items))
    run = plugin_manager.run_plugin(
        db,
        "sc_ggzyjy_s004",
        override_config={
            "days_back": days_back,
            "max_items": max_items,
            "keyword": payload.keyword.strip(),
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


@router.post("/rematch", response_model=ApiResponse[dict[str, Any]])
async def trigger_sc_ggzyjy_rematch(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    result = rematch_all_sc_ggzyjy_items(db)
    return ApiResponse(data=result, request_id=getattr(request.state, "request_id", ""))


@router.get("/items", response_model=ApiResponse[dict[str, Any]])
async def list_sc_ggzyjy_items(
    request: Request,
    q: str = Query(default=""),
    only_matched: bool = Query(default=False),
    region: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    source = db.execute(
        select(DataSource).where(DataSource.name == SC_GGZYJY_SOURCE_NAME)
    ).scalar_one_or_none()
    if not source:
        return ApiResponse(
            data={"items": [], "total": 0, "page": page, "page_size": page_size},
            request_id=getattr(request.state, "request_id", ""),
        )

    docs = db.execute(
        select(RawDocument)
        .where(RawDocument.source_id == source.id)
        .order_by(desc(RawDocument.published_at), desc(RawDocument.id))
    ).scalars().all()

    kw = q.strip().lower()
    filtered: list[dict[str, Any]] = []
    for doc in docs:
        meta = doc.metadata_json if isinstance(doc.metadata_json, dict) else {}
        extracted = meta.get("extracted") or {}
        matches = meta.get("matched_opportunities") or []

        if only_matched and not matches:
            continue
        if region.strip() and doc.region != region.strip():
            continue
        if kw:
            haystack = " ".join(
                [
                    doc.title or "",
                    str(extracted.get("buyer_name") or ""),
                    str(extracted.get("winner_name") or ""),
                    str(extracted.get("summary") or ""),
                ]
            ).lower()
            if kw not in haystack:
                continue

        filtered.append(
            {
                "id": doc.id,
                "title": doc.title,
                "source_url": doc.source_url,
                "published_at": doc.published_at.isoformat() if doc.published_at else None,
                "collected_at": doc.collected_at.isoformat() if doc.collected_at else None,
                "region": doc.region,
                "industry": doc.industry,
                "department": doc.department,
                "extracted": extracted,
                "matched_opportunities": matches,
            }
        )

    # 已匹配商机的条目优先排前，其余按发布时间降序
    filtered.sort(
        key=lambda x: (
            1 if x["matched_opportunities"] else 0,
            x["published_at"] or "",
            x["id"],
        ),
        reverse=True,
    )
    total = len(filtered)
    start = (page - 1) * page_size
    page_items = filtered[start : start + page_size]

    return ApiResponse(
        data={
            "items": page_items,
            "total": total,
            "page": page,
            "page_size": page_size,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
