from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, require_permissions
from app.models.entities import SystemTaskRun
from app.schemas.common import ApiResponse
from app.services.system_jobs import run_auto_crawl_task, run_nightly_ai_audit_task

router = APIRouter(prefix="/system-jobs", tags=["System Automation"])


def _serialize_run(run: SystemTaskRun) -> dict[str, Any]:
    return {
        "id": run.id,
        "task_type": run.task_type,
        "trigger_mode": run.trigger_mode,
        "triggered_by": run.triggered_by,
        "status": run.status,
        "summary": run.summary,
        "detail": run.detail_json or {},
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
    }


@router.get("/runs", response_model=ApiResponse[list[dict[str, Any]]])
async def list_task_runs(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    runs = db.execute(
        select(SystemTaskRun).order_by(desc(SystemTaskRun.id)).limit(30)
    ).scalars().all()
    return ApiResponse(
        data=[_serialize_run(r) for r in runs],
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/auto-crawl", response_model=ApiResponse[dict[str, Any]])
async def trigger_auto_crawl(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("crawler:execute")),
) -> ApiResponse[dict[str, Any]]:
    run = run_auto_crawl_task(db, trigger_mode="manual", user=current_user)
    return ApiResponse(
        data=_serialize_run(run),
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/nightly-ai-audit", response_model=ApiResponse[dict[str, Any]])
async def trigger_nightly_ai_audit(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("ai_audit:nightly_run")),
) -> ApiResponse[dict[str, Any]]:
    run = run_nightly_ai_audit_task(db, trigger_mode="manual", user=current_user)
    return ApiResponse(
        data=_serialize_run(run),
        request_id=getattr(request.state, "request_id", ""),
    )
