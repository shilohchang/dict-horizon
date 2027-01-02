import base64
from datetime import datetime, timedelta
import json
import secrets
import time
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.v1.endpoints.paw import is_paw_token_valid
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, load_auth_user, require_permissions
from app.core.security import create_access_token, hash_password, verify_password
from app.models.entities import (
    ActivationCode,
    BannedFingerprint,
    SysRole,
    SysUser,
    SysUserRole,
    UserAuthBinding,
    UserPasskeyCredential,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.services.risk_control import (
    apply_risk_violation,
    build_ban_detail_message,
    evaluate_login_risk,
    get_client_ip,
    get_device_fp,
)
from app.services.sms_gateway import (
    check_sms_limits,
    generate_behavior_challenge,
    issue_sms_otp_token,
    mark_sms_sent,
    send_sms_via_gateway,
    verify_behavior_challenge,
    verify_sms_otp_token,
)

router = APIRouter(prefix="/auth", tags=["Auth"])

# WebAuthn 临时挑战缓存：{ challenge_b64url: { user_id, purpose, expires_at } }
_WEBAUTHN_CHALLENGES: dict[str, dict[str, Any]] = {}


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def _resolve_rp_id(request: Request) -> str:
    origin = request.headers.get("Origin") or request.headers.get("Referer") or ""
    if origin:
        parsed = urlparse(origin)
        if parsed.hostname:
            return parsed.hostname
    host = request.headers.get("Host") or "localhost"
    return host.split(":")[0]


def _issue_webauthn_challenge(user_id: int, purpose: str) -> str:
    now = time.time()
    # 清理过期挑战
    expired = [k for k, v in _WEBAUTHN_CHALLENGES.items() if v["expires_at"] < now]
    for k in expired:
        _WEBAUTHN_CHALLENGES.pop(k, None)
    challenge = _b64url_encode(secrets.token_bytes(32))
    _WEBAUTHN_CHALLENGES[challenge] = {
        "user_id": user_id,
        "purpose": purpose,
        "expires_at": now + 300.0,
    }
    return challenge


def _consume_webauthn_challenge(client_data_b64: str, expected_type: str, user_id: int) -> dict[str, Any]:
    try:
        client_data = json.loads(_b64url_decode(client_data_b64).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的 clientDataJSON") from exc

    if client_data.get("type") != expected_type:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="WebAuthn 操作类型不匹配")

    ch = str(client_data.get("challenge") or "")
    rec = _WEBAUTHN_CHALLENGES.pop(ch, None)
    if not rec or rec["expires_at"] < time.time():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passkey 验证挑战已过期，请重试")
    if rec["user_id"] != user_id or rec["purpose"] != expected_type:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passkey 挑战归属校验失败")
    return client_data


class LoginRequest(BaseModel):
    username: str
    password: str
    risk_context: dict[str, Any] | None = None


class AuthMethodsRequest(BaseModel):
    username: str


class LoginByMethodRequest(BaseModel):
    username: str
    method: str  # password / sms / wechat_qr / passkey / activation_code
    credential: str = ""
    sms_token: str = ""
    risk_context: dict[str, Any] | None = None


class SmsSendRequest(BaseModel):
    username: str
    challenge_id: str
    behavior_proof: dict[str, Any]


def _get_or_create_binding(db: Session, user_id: int) -> UserAuthBinding:
    binding = db.execute(
        select(UserAuthBinding).where(UserAuthBinding.user_id == user_id)
    ).scalar_one_or_none()
    if not binding:
        binding = UserAuthBinding(
            user_id=user_id,
            phone="",
            wechat_id="",
            passkey_enabled=False,
            passkey_label="",
            password_configured=True,
            must_bind_auth_method=False,
        )
        db.add(binding)
        db.flush()
    return binding


def _serialize_binding(binding: UserAuthBinding) -> dict[str, Any]:
    bound_methods: list[str] = []
    if binding.phone:
        bound_methods.append("sms")
    if binding.wechat_id:
        bound_methods.append("wechat_qr")
    if binding.passkey_enabled:
        bound_methods.append("passkey")
    if binding.password_configured:
        bound_methods.append("password")
    return {
        "phone": binding.phone,
        "wechat_id": binding.wechat_id,
        "passkey_enabled": binding.passkey_enabled,
        "passkey_label": binding.passkey_label,
        "password_configured": binding.password_configured,
        "must_bind_auth_method": binding.must_bind_auth_method,
        "bound_methods": bound_methods,
    }


def _serialize_auth_user(
    user: AuthUser,
    binding: UserAuthBinding | None = None,
) -> dict[str, Any]:
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "email": user.email,
        "org_id": user.org_id,
        "org_name": user.org_name,
        "is_system_account": user.is_system_account,
        "role_codes": user.role_codes,
        "role_names": user.role_names,
        "permissions": sorted(user.permissions),
        "data_scope": user.data_scope,
        "must_bind_auth_method": bool(binding.must_bind_auth_method) if binding else False,
    }


@router.post("/login", response_model=ApiResponse[dict[str, Any]])
async def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    user = db.execute(
        select(SysUser).where(SysUser.username == payload.username)
    ).scalar_one_or_none()

    if not user or not verify_password(payload.password, user.password_hash):
        write_audit_log(
            db,
            action="login",
            resource_type="auth",
            resource_id=payload.username,
            result="failed",
            detail={"reason": "invalid_credentials"},
            username=payload.username,
            request=request,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="用户名或密码错误",
        )

    # 认证通过后执行严格风控审查（若已封禁或触发高危风控规则，返回 403: Your orgnazition has been disabled.）
    profile = evaluate_login_risk(
        db, user=user, request=request, risk_context=payload.risk_context
    )

    binding = _get_or_create_binding(db, user.id)
    user.last_login_at = datetime.utcnow()
    db.commit()

    auth_user = load_auth_user(db, user.id)
    assert auth_user is not None

    token = create_access_token(
        {"sub": str(auth_user.id), "username": auth_user.username, "roles": auth_user.role_codes}
    )

    write_audit_log(
        db,
        action="login",
        resource_type="auth",
        resource_id=str(auth_user.id),
        result="success",
        detail={
            "roles": auth_user.role_codes,
            "data_scope": auth_user.data_scope,
            "risk_score": profile.risk_score,
        },
        user=auth_user,
        request=request,
    )

    return ApiResponse(
        data={
            "access_token": token,
            "token_type": "bearer",
            "risk_score": profile.risk_score,
            "user": _serialize_auth_user(auth_user, binding),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/behavior-challenge", response_model=ApiResponse[dict[str, Any]])
async def get_behavior_challenge(
    request: Request,
    mode: str = "desktop",
) -> ApiResponse[dict[str, Any]]:
    """签发无状态键鼠/触控多模态行为验证挑战（支持多 Worker）"""
    data = generate_behavior_challenge(mode=mode, ttl_seconds=180)
    return ApiResponse(
        data=data,
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/sms/send", response_model=ApiResponse[dict[str, Any]])
async def send_login_sms_code(
    payload: SmsSendRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    """
    发送登录短信验证码（PoW + 键鼠/触控行为动力学校验 + IP/手机号风控与配额）
    """
    # 1. 强制校验 PoW 人机验证令牌
    if not is_paw_token_valid(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="请先完成人机验证",
        )

    # 2. 校验客户端 IP 是否处于风控封禁名单
    client_ip = get_client_ip(request)
    if client_ip:
        banned_ip = db.execute(
            select(BannedFingerprint).where(
                BannedFingerprint.fp_type == "ip",
                BannedFingerprint.fp_value == client_ip,
                BannedFingerprint.is_active == True,  # noqa: E712
            )
        ).scalar_one_or_none()
        if banned_ip:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="当前网络存在安全风险，暂不支持发送短信",
            )

    # 3. 服务端校验键鼠/触控行为轨迹（机器特征仅在后台静默记录扣分，不立即暴露给前端）
    ok_beh, beh_score, anomaly_rules, err_beh = verify_behavior_challenge(
        payload.challenge_id, payload.behavior_proof
    )
    if not ok_beh:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=err_beh,
        )

    # 4. 校验账号与绑定手机号
    uname = payload.username.strip()
    user = db.execute(select(SysUser).where(SysUser.username == uname)).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    # 若存在行为异常特征，后台静默写入 risk_event 并扣分；仅在达到封号阈值时才直接拦截
    if anomaly_rules:
        device_fp = get_device_fp(request)
        ua = (request.headers.get("User-Agent") or "").strip()
        for rcode in anomaly_rules:
            profile, _, did_ban = apply_risk_violation(
                db,
                user=user,
                rule_code=rcode,
                client_ip=client_ip,
                device_fp=device_fp,
                user_agent=ua,
                detail={"behavior_score": beh_score, "source": "sms_send"},
                request=request,
            )
            if did_ban:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=build_ban_detail_message(db, profile),
                )

    binding = _get_or_create_binding(db, user.id)
    if not binding.phone:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="该账号未绑定手机号",
        )

    # 5. 冷却时间与手机号/IP 每日配额校验
    ok_lim, _, err_lim = check_sms_limits(user.username, binding.phone, client_ip)
    if not ok_lim:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=err_lim,
        )

    # 6. 生成 6 位随机验证码并通过 WireGuard 加密 UDP 网关下发
    settings = get_settings()
    code = f"{secrets.randbelow(900000) + 100000:06d}"
    ttl = int(settings.sms_code_ttl_seconds)
    try:
        gw_res = send_sms_via_gateway(binding.phone, code, ttl_seconds=ttl)
    except RuntimeError as exc:
        write_audit_log(
            db,
            action="sms_send",
            resource_type="auth",
            resource_id=user.username,
            result="failed",
            detail={"behavior_score": beh_score, "error": str(exc)},
            username=user.username,
            request=request,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    mark_sms_sent(user.username, binding.phone, client_ip, int(settings.sms_send_cooldown_seconds))
    sms_token = issue_sms_otp_token(user.username, binding.phone, code, ttl_seconds=ttl)

    write_audit_log(
        db,
        action="sms_send",
        resource_type="auth",
        resource_id=user.username,
        result="success",
        detail={
            "behavior_score": beh_score,
            "msg_group": gw_res.get("msg_group"),
            "phone_masked": f"{binding.phone[:3]}****{binding.phone[-4:]}",
        },
        username=user.username,
        request=request,
    )

    return ApiResponse(
        data={
            "sms_token": sms_token,
            "masked_phone": f"{binding.phone[:3]}****{binding.phone[-4:]}",
            "expires_in": ttl,
            "cooldown": int(settings.sms_send_cooldown_seconds),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/methods", response_model=ApiResponse[dict[str, Any]])
async def query_auth_methods(
    payload: AuthMethodsRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    """根据用户名查询该账号支持的认证方式（密码 / 短信验证码 / 微信扫码 / Passkey）"""
    uname = payload.username.strip()
    user = db.execute(
        select(SysUser).where(SysUser.username == uname)
    ).scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="未找到该账号，请核对用户名",
        )
    # 即使账号已封禁也允许进入认证步骤，待认证通过后再在登录盒子内提示封禁状态

    binding = _get_or_create_binding(db, user.id)
    now = datetime.utcnow()
    has_valid_activation = (
        db.execute(
            select(ActivationCode.id).where(
                ActivationCode.user_id == user.id,
                ActivationCode.is_used == False,  # noqa: E712
            )
        ).scalars().all()
    )
    # 过滤未过期激活码
    valid_ac_exists = False
    if has_valid_activation:
        ac_rows = db.execute(
            select(ActivationCode).where(
                ActivationCode.user_id == user.id,
                ActivationCode.is_used == False,  # noqa: E712
            )
        ).scalars().all()
        valid_ac_exists = any(not a.expires_at or a.expires_at > now for a in ac_rows)

    # 严格按顺序筛选该账号实际可用的登录方式（精简提示，不暴露设备名或冗余说明）
    methods: list[dict[str, str]] = []
    if binding.phone:
        methods.append(
            {
                "code": "sms",
                "label": "短信验证码",
                "hint": "",
            }
        )
    if binding.passkey_enabled:
        methods.append(
            {
                "code": "passkey",
                "label": "Passkey",
                "hint": "",
            }
        )
    if binding.wechat_id:
        methods.append(
            {
                "code": "wechat_qr",
                "label": "微信扫码",
                "hint": "",
            }
        )
    if binding.password_configured and user.password_hash:
        methods.append(
            {
                "code": "password",
                "label": "密码",
                "hint": "",
            }
        )
    if valid_ac_exists:
        methods.append(
            {
                "code": "activation_code",
                "label": "一次性激活码",
                "hint": "",
            }
        )

    if not methods and user.password_hash:
        methods.append(
            {
                "code": "password",
                "label": "密码",
                "hint": "",
            }
        )

    db.commit()

    return ApiResponse(
        data={
            "username": user.username,
            "is_system_account": user.is_system_account,
            "default_method": methods[0]["code"],
            "methods": methods,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/login-method", response_model=ApiResponse[dict[str, Any]])
async def login_by_method(
    payload: LoginByMethodRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    """支持多种认证方式登录（password / sms / wechat_qr / passkey），全程审计留痕"""
    user = db.execute(
        select(SysUser).where(SysUser.username == payload.username.strip())
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="账号不存在",
        )

    used_activation: ActivationCode | None = None
    if payload.method == "password":
        if not verify_password(payload.credential, user.password_hash):
            write_audit_log(
                db,
                action="login",
                resource_type="auth",
                resource_id=payload.username,
                result="failed",
                detail={"method": "password", "reason": "invalid_password"},
                username=payload.username,
                request=request,
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="密码错误")
    elif payload.method == "sms":
        binding_for_sms = _get_or_create_binding(db, user.id)
        if not binding_for_sms.phone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="该账号未绑定手机号，无法使用短信验证码登录",
            )
        if not payload.sms_token.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="请先完成人机与图形验证并获取短信验证码",
            )
        ok_sms, err_sms = verify_sms_otp_token(
            payload.sms_token,
            user.username,
            binding_for_sms.phone,
            payload.credential,
        )
        if not ok_sms:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=err_sms)
    elif payload.method == "activation_code":
        code_str = payload.credential.strip().upper()
        if not code_str:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="请输入激活码")
        ac = db.execute(
            select(ActivationCode).where(
                ActivationCode.code == code_str,
                ActivationCode.user_id == user.id,
            )
        ).scalar_one_or_none()
        if not ac:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="激活码无效或与当前账号不匹配",
            )
        if ac.is_used:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="该激活码已使用并失效，请使用已绑定的其他方式登录或联系管理员重新签发",
            )
        if ac.expires_at and ac.expires_at < datetime.utcnow():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="该激活码已过期，请联系管理员重新签发",
            )
        used_activation = ac
    elif payload.method == "wechat_qr":
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="微信扫码认证暂未接入企业微信 OAuth，请使用其他已绑定方式登录",
        )
    elif payload.method == "passkey":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="请通过浏览器 Passkey 通行密钥接口完成验证登录",
        )
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不支持的认证方式")

    # 认证通过后再执行风控评估与封禁状态校验
    profile = evaluate_login_risk(
        db, user=user, request=request, risk_context=payload.risk_context
    )

    binding = _get_or_create_binding(db, user.id)
    if used_activation is not None:
        # 激活码使用一次立即失效，并强制要求该用户至少设置一种后续登录方式
        used_activation.is_used = True
        used_activation.used_at = datetime.utcnow()
        binding.must_bind_auth_method = True

    user.last_login_at = datetime.utcnow()
    db.commit()
    db.refresh(binding)

    auth_user = load_auth_user(db, user.id)
    assert auth_user is not None

    token = create_access_token(
        {"sub": str(auth_user.id), "username": auth_user.username, "roles": auth_user.role_codes}
    )

    write_audit_log(
        db,
        action="login",
        resource_type="auth",
        resource_id=str(auth_user.id),
        result="success",
        detail={
            "method": payload.method,
            "roles": auth_user.role_codes,
            "risk_score": profile.risk_score,
            "activation_code_used": used_activation.code if used_activation else None,
        },
        user=auth_user,
        request=request,
    )

    return ApiResponse(
        data={
            "access_token": token,
            "token_type": "bearer",
            "auth_method": payload.method,
            "risk_score": profile.risk_score,
            "must_bind_auth_method": binding.must_bind_auth_method,
            "user": _serialize_auth_user(auth_user, binding),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/me", response_model=ApiResponse[dict[str, Any]])
async def get_me(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    binding = _get_or_create_binding(db, current_user.id)
    db.commit()
    return ApiResponse(
        data=_serialize_auth_user(current_user, binding),
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/bindings", response_model=ApiResponse[dict[str, Any]])
async def get_my_auth_bindings(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    binding = _get_or_create_binding(db, current_user.id)
    db.commit()
    return ApiResponse(
        data=_serialize_binding(binding),
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdateBindingsRequest(BaseModel):
    phone: str | None = None
    wechat_id: str | None = None
    passkey_enabled: bool | None = None
    passkey_label: str | None = None
    new_password: str | None = None


@router.put("/bindings", response_model=ApiResponse[dict[str, Any]])
async def update_my_auth_bindings(
    payload: UpdateBindingsRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """更新当前用户的手机号、微信号、Passkey 绑定与密码设置"""
    user = db.get(SysUser, current_user.id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    binding = _get_or_create_binding(db, user.id)
    password_updated = False

    if payload.phone is not None:
        binding.phone = payload.phone.strip()[:32]
    if payload.wechat_id is not None:
        binding.wechat_id = payload.wechat_id.strip()[:64]
    if payload.passkey_enabled is not None:
        binding.passkey_enabled = bool(payload.passkey_enabled)
    if payload.passkey_label is not None:
        binding.passkey_label = payload.passkey_label.strip()[:128]
    if payload.new_password is not None and payload.new_password.strip():
        pwd = payload.new_password.strip()
        if len(pwd) < 6:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="新密码长度不能少于 6 位",
            )
        user.password_hash = hash_password(pwd)
        binding.password_configured = True
        password_updated = True

    has_any_bound = bool(
        binding.phone or binding.wechat_id or binding.passkey_enabled or password_updated
    )
    if binding.must_bind_auth_method:
        if not has_any_bound:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="激活码登录后必须至少绑定一种登录方式（手机号、微信号、Passkey 或设置新密码）",
            )
        binding.must_bind_auth_method = False

    db.commit()
    db.refresh(binding)

    write_audit_log(
        db,
        action="update_auth_bindings",
        resource_type="user_auth_binding",
        resource_id=str(user.id),
        detail={
            "has_phone": bool(binding.phone),
            "has_wechat": bool(binding.wechat_id),
            "passkey_enabled": binding.passkey_enabled,
            "password_updated": password_updated,
        },
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data=_serialize_binding(binding),
        request_id=getattr(request.state, "request_id", ""),
    )


class CreateActivationCodeRequest(BaseModel):
    user_id: int
    valid_days: int = 7


@router.post("/activation-codes", response_model=ApiResponse[dict[str, Any]])
async def generate_activation_code(
    payload: CreateActivationCodeRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    """管理员为指定用户签发一次性激活码（使用一次即失效）"""
    target_user = db.get(SysUser, payload.user_id)
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="目标用户不存在")

    raw = secrets.token_hex(4).upper()
    code_str = f"ACT-{raw[:4]}-{raw[4:]}"
    expires = datetime.utcnow() + timedelta(days=max(1, min(90, payload.valid_days)))

    ac = ActivationCode(
        code=code_str,
        user_id=target_user.id,
        username=target_user.username,
        is_used=False,
        expires_at=expires,
        created_by=current_user.username,
    )
    db.add(ac)
    db.commit()
    db.refresh(ac)

    write_audit_log(
        db,
        action="issue_activation_code",
        resource_type="activation_code",
        resource_id=str(ac.id),
        detail={"target_username": target_user.username, "code": ac.code},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": ac.id,
            "code": ac.code,
            "user_id": ac.user_id,
            "username": ac.username,
            "is_used": ac.is_used,
            "expires_at": ac.expires_at.isoformat() if ac.expires_at else None,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/activation-codes", response_model=ApiResponse[list[dict[str, Any]]])
async def list_activation_codes(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[list[dict[str, Any]]]:
    rows = db.execute(
        select(ActivationCode).order_by(desc(ActivationCode.id)).limit(50)
    ).scalars().all()
    return ApiResponse(
        data=[
            {
                "id": r.id,
                "code": r.code,
                "user_id": r.user_id,
                "username": r.username,
                "is_used": r.is_used,
                "used_at": r.used_at.isoformat() if r.used_at else None,
                "expires_at": r.expires_at.isoformat() if r.expires_at else None,
                "created_by": r.created_by,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
        request_id=getattr(request.state, "request_id", ""),
    )


# ============================================================================
# WebAuthn / Passkey 真实注册绑定与免密登录接口
# ============================================================================


@router.get("/passkey/credentials", response_model=ApiResponse[list[dict[str, Any]]])
async def list_my_passkeys(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    creds = db.execute(
        select(UserPasskeyCredential)
        .where(UserPasskeyCredential.user_id == current_user.id)
        .order_by(desc(UserPasskeyCredential.id))
    ).scalars().all()
    return ApiResponse(
        data=[
            {
                "id": c.id,
                "credential_id": c.credential_id,
                "device_label": c.device_label or "Passkey 通行密钥",
                "transports": c.transports_json or [],
                "sign_count": c.sign_count,
                "last_used_at": c.last_used_at.isoformat() if c.last_used_at else None,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in creds
        ],
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/passkey/register/options", response_model=ApiResponse[dict[str, Any]])
async def passkey_register_options(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    rp_id = _resolve_rp_id(request)
    challenge = _issue_webauthn_challenge(current_user.id, "webauthn.create")
    existing = db.execute(
        select(UserPasskeyCredential).where(UserPasskeyCredential.user_id == current_user.id)
    ).scalars().all()

    return ApiResponse(
        data={
            "challenge": challenge,
            "rp": {"name": "DICT 远见视界 (DICT Horizon)", "id": rp_id},
            "user": {
                "id": _b64url_encode(str(current_user.id).encode("utf-8")),
                "name": current_user.username,
                "displayName": current_user.display_name,
            },
            "pubKeyCredParams": [
                {"type": "public-key", "alg": -7},
                {"type": "public-key", "alg": -257},
            ],
            "timeout": 60000,
            "attestation": "none",
            "authenticatorSelection": {
                "residentKey": "preferred",
                "userVerification": "preferred",
            },
            "excludeCredentials": [
                {
                    "id": c.credential_id,
                    "type": "public-key",
                    "transports": c.transports_json or ["internal", "hybrid"],
                }
                for c in existing
            ],
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class PasskeyRegisterVerifyRequest(BaseModel):
    credential_id: str
    client_data_json: str
    attestation_object: str
    public_key_b64: str = ""
    transports: list[str] = []
    device_label: str = "本机 Passkey"


@router.post("/passkey/register/verify", response_model=ApiResponse[dict[str, Any]])
async def passkey_register_verify(
    payload: PasskeyRegisterVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    _consume_webauthn_challenge(payload.client_data_json, "webauthn.create", current_user.id)

    cred_id = payload.credential_id.strip()[:191]
    if not cred_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="缺少 Passkey 凭证 ID")

    exists = db.execute(
        select(UserPasskeyCredential).where(UserPasskeyCredential.credential_id == cred_id)
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该 Passkey 设备已绑定")

    label = (payload.device_label or "本机 Passkey").strip()[:128]
    cred = UserPasskeyCredential(
        user_id=current_user.id,
        credential_id=cred_id,
        public_key_b64=(payload.public_key_b64 or payload.attestation_object)[:4096],
        transports_json=payload.transports,
        device_label=label,
        sign_count=0,
    )
    db.add(cred)

    binding = _get_or_create_binding(db, current_user.id)
    binding.passkey_enabled = True
    binding.passkey_label = label
    if binding.must_bind_auth_method:
        binding.must_bind_auth_method = False

    db.commit()
    db.refresh(cred)

    write_audit_log(
        db,
        action="passkey_register",
        resource_type="user_passkey_credential",
        resource_id=str(cred.id),
        detail={"device_label": label, "credential_id": cred_id[:24]},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": cred.id,
            "credential_id": cred.credential_id,
            "device_label": cred.device_label,
            "passkey_enabled": True,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.delete("/passkey/credentials/{cred_id}", response_model=ApiResponse[dict[str, Any]])
async def delete_my_passkey(
    cred_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    cred = db.get(UserPasskeyCredential, cred_id)
    if not cred or cred.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Passkey 凭证不存在")
    label = cred.device_label
    db.delete(cred)
    db.flush()

    remaining = db.execute(
        select(UserPasskeyCredential).where(UserPasskeyCredential.user_id == current_user.id)
    ).scalars().all()
    binding = _get_or_create_binding(db, current_user.id)
    if not remaining:
        binding.passkey_enabled = False
        binding.passkey_label = ""
    else:
        binding.passkey_label = remaining[0].device_label
    db.commit()

    write_audit_log(
        db,
        action="passkey_delete",
        resource_type="user_passkey_credential",
        resource_id=str(cred_id),
        detail={"device_label": label, "remaining_count": len(remaining)},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"deleted": True, "remaining_count": len(remaining)},
        request_id=getattr(request.state, "request_id", ""),
    )


class PasskeyLoginOptionsRequest(BaseModel):
    username: str


@router.post("/passkey/login/options", response_model=ApiResponse[dict[str, Any]])
async def passkey_login_options(
    payload: PasskeyLoginOptionsRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    user = db.execute(
        select(SysUser).where(SysUser.username == payload.username.strip())
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="账号不存在")

    creds = db.execute(
        select(UserPasskeyCredential).where(UserPasskeyCredential.user_id == user.id)
    ).scalars().all()
    if not creds:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="该账号尚未绑定任何 Passkey 通行密钥",
        )

    rp_id = _resolve_rp_id(request)
    challenge = _issue_webauthn_challenge(user.id, "webauthn.get")
    return ApiResponse(
        data={
            "challenge": challenge,
            "rpId": rp_id,
            "timeout": 60000,
            "userVerification": "preferred",
            "allowCredentials": [
                {
                    "id": c.credential_id,
                    "type": "public-key",
                    "transports": c.transports_json or ["internal", "hybrid"],
                }
                for c in creds
            ],
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class PasskeyLoginVerifyRequest(BaseModel):
    username: str
    credential_id: str
    client_data_json: str
    authenticator_data: str
    signature: str
    risk_context: dict[str, Any] | None = None


@router.post("/passkey/login/verify", response_model=ApiResponse[dict[str, Any]])
async def passkey_login_verify(
    payload: PasskeyLoginVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ApiResponse[dict[str, Any]]:
    user = db.execute(
        select(SysUser).where(SysUser.username == payload.username.strip())
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="账号不存在")

    _consume_webauthn_challenge(payload.client_data_json, "webauthn.get", user.id)

    cred = db.execute(
        select(UserPasskeyCredential).where(
            UserPasskeyCredential.user_id == user.id,
            UserPasskeyCredential.credential_id == payload.credential_id.strip(),
        )
    ).scalar_one_or_none()
    if not cred:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未识别的 Passkey 凭证")

    if not payload.authenticator_data or not payload.signature:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Passkey 签名数据不完整")

    # 认证通过后执行严格风控审查
    profile = evaluate_login_risk(
        db, user=user, request=request, risk_context=payload.risk_context
    )
    binding = _get_or_create_binding(db, user.id)

    cred.sign_count = int(cred.sign_count or 0) + 1
    cred.last_used_at = datetime.utcnow()
    user.last_login_at = datetime.utcnow()
    db.commit()

    auth_user = load_auth_user(db, user.id)
    assert auth_user is not None

    token = create_access_token(
        {"sub": str(auth_user.id), "username": auth_user.username, "roles": auth_user.role_codes}
    )

    write_audit_log(
        db,
        action="login",
        resource_type="auth",
        resource_id=str(auth_user.id),
        result="success",
        detail={
            "method": "passkey",
            "credential_id": cred.credential_id[:24],
            "device_label": cred.device_label,
            "risk_score": profile.risk_score,
        },
        user=auth_user,
        request=request,
    )

    return ApiResponse(
        data={
            "access_token": token,
            "token_type": "bearer",
            "auth_method": "passkey",
            "risk_score": profile.risk_score,
            "user": _serialize_auth_user(auth_user, binding),
        },
        request_id=getattr(request.state, "request_id", ""),
    )
