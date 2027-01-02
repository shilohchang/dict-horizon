from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, require_permissions
from app.models.entities import SysUser
from app.schemas.common import ApiResponse
from app.services.risk_control import (
    BAN_DISPLAY_MESSAGE,
    RISK_RULES,
    apply_risk_violation,
    build_ban_detail_message,
    get_client_ip,
    get_device_fp,
    get_risk_settings,
    list_risk_overview,
    set_auto_ban_enabled,
    unban_user_risk_profile,
)

router = APIRouter(prefix="/risk", tags=["Account Risk Control"])


@router.get("/overview", response_model=ApiResponse[dict[str, Any]])
async def get_risk_overview(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(require_permissions("admin:audit_read")),
) -> ApiResponse[dict[str, Any]]:
    data = list_risk_overview(db)
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class UpdateRiskSettingsRequest(BaseModel):
    auto_ban_enabled: bool


@router.put("/settings", response_model=ApiResponse[dict[str, Any]])
async def update_risk_settings(
    payload: UpdateRiskSettingsRequest,
    request: Request,
    _: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    data = set_auto_ban_enabled(payload.auto_ban_enabled)
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class ReportBehaviorRequest(BaseModel):
    rule_code: str  # auto_clicker / suspected_ai_assistant / suspected_crawler
    device_fp: str = ""
    detail: dict[str, Any] | None = None


@router.post("/report-behavior", response_model=ApiResponse[dict[str, Any]])
async def report_behavior_anomaly(
    payload: ReportBehaviorRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """前端行为探针上报：监测到鼠标点击器、WebDriver/AI助手或异常高频抓取时触发扣分/封号"""
    if payload.rule_code not in RISK_RULES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支持的行为风控类型")

    user = db.get(SysUser, current_user.id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    client_ip = get_client_ip(request)
    device_fp = payload.device_fp.strip() or get_device_fp(request)
    ua = (request.headers.get("User-Agent") or "").strip()

    profile, ev, did_ban = apply_risk_violation(
        db,
        user=user,
        rule_code=payload.rule_code,
        client_ip=client_ip,
        device_fp=device_fp,
        user_agent=ua,
        detail=payload.detail or {},
        request=request,
    )
    return ApiResponse(
        data={
            "user_id": user.id,
            "risk_score": profile.risk_score,
            "status": profile.status,
            "banned": did_ban,
            "ban_message": build_ban_detail_message(db, profile) if did_ban else "",
            "ban_reason": profile.ban_reason if did_ban else "",
            "event_id": ev.id,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class UnbanRequest(BaseModel):
    clear_fingerprints: bool = True


@router.post("/users/{user_id}/unban", response_model=ApiResponse[dict[str, Any]])
async def unban_user(
    user_id: int,
    payload: UnbanRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    user = db.get(SysUser, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    profile = unban_user_risk_profile(
        db,
        user=user,
        clear_fingerprints=payload.clear_fingerprints,
        operator_username=current_user.username,
    )
    return ApiResponse(
        data={
            "user_id": user.id,
            "username": user.username,
            "risk_score": profile.risk_score,
            "status": profile.status,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class TriggerRuleRequest(BaseModel):
    rule_code: str
    client_ip: str = ""
    device_fp: str = ""
    note: str = ""


@router.post("/users/{user_id}/trigger-rule", response_model=ApiResponse[dict[str, Any]])
async def trigger_risk_rule_for_user(
    user_id: int,
    payload: TriggerRuleRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    """管理员风控处置/演练：对指定账号记录某项风控异常（自动扣分、封号并登记关联设备/IP）"""
    if payload.rule_code not in RISK_RULES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的风控规则编码")
    user = db.get(SysUser, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    profile, ev, did_ban = apply_risk_violation(
        db,
        user=user,
        rule_code=payload.rule_code,
        client_ip=payload.client_ip.strip() or get_client_ip(request),
        device_fp=payload.device_fp.strip() or get_device_fp(request),
        user_agent=(request.headers.get("User-Agent") or "").strip(),
        detail={"triggered_by": current_user.username, "note": payload.note},
        request=request,
    )
    return ApiResponse(
        data={
            "user_id": user.id,
            "username": user.username,
            "risk_score": profile.risk_score,
            "status": profile.status,
            "banned": did_ban,
            "ban_message": build_ban_detail_message(db, profile) if did_ban else "",
            "ban_reason": profile.ban_reason if did_ban else "",
            "event_id": ev.id,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
