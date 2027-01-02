from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, require_permissions
from app.plugins.manager import plugin_manager
from app.schemas.common import ApiResponse

router = APIRouter(prefix="/plugins", tags=["Collector Plugins"])


@router.get("", response_model=ApiResponse[dict[str, Any]])
async def list_collector_plugins(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    data = plugin_manager.list_plugins(db)
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


@router.get("/quick-actions", response_model=ApiResponse[list[dict[str, Any]]])
async def list_plugin_quick_actions(
    request: Request,
    mount_target: str | None = None,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    """获取已启用插件对外暴露的快捷操作（可按挂载页面 mount_target 筛选）"""
    actions = plugin_manager.list_quick_actions(db, mount_target=mount_target)
    return ApiResponse(data=actions, request_id=getattr(request.state, "request_id", ""))


@router.post("/scan", response_model=ApiResponse[dict[str, Any]])
async def scan_collector_plugins(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(require_permissions("admin:users_read")),
) -> ApiResponse[dict[str, Any]]:
    result = plugin_manager.scan_directory(db)
    return ApiResponse(data=result, request_id=getattr(request.state, "request_id", ""))


class UpdatePluginRequest(BaseModel):
    is_enabled: bool | None = None
    schedule: str | None = None
    schedule_enabled: bool | None = None
    config: dict[str, Any] | None = None


@router.patch("/{plugin_id}", response_model=ApiResponse[dict[str, Any]])
async def update_collector_plugin(
    plugin_id: str,
    payload: UpdatePluginRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users_read")),
) -> ApiResponse[dict[str, Any]]:
    try:
        data = plugin_manager.update_plugin_config(
            db,
            plugin_id,
            is_enabled=payload.is_enabled,
            schedule=payload.schedule,
            schedule_enabled=payload.schedule_enabled,
            config=payload.config,
            user=current_user,
        )
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class RunPluginRequest(BaseModel):
    config: dict[str, Any] | None = None


@router.post("/{plugin_id}/run", response_model=ApiResponse[dict[str, Any]])
async def run_collector_plugin(
    plugin_id: str,
    payload: RunPluginRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    try:
        run = plugin_manager.run_plugin(
            db,
            plugin_id,
            override_config=payload.config,
            trigger_mode="manual",
            user=current_user,
        )
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return ApiResponse(
        data={
            "id": run.id,
            "task_type": run.task_type,
            "status": run.status,
            "summary": run.summary,
            "detail": run.detail_json or {},
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/{plugin_id}/actions/{action_id}", response_model=ApiResponse[dict[str, Any]])
async def trigger_plugin_quick_action(
    plugin_id: str,
    action_id: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """执行插件声明的指定快捷操作"""
    try:
        run = plugin_manager.run_quick_action(
            db,
            plugin_id,
            action_id,
            user=current_user,
        )
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return ApiResponse(
        data={
            "id": run.id,
            "task_type": run.task_type,
            "status": run.status,
            "summary": run.summary,
            "detail": run.detail_json or {},
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
