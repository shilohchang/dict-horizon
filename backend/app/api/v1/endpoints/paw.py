from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import AuthUser, require_permissions
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/paw", tags=["PoW Shield"])

# 运行期配置（默认开启，16-bit 在手机与桌面端均可快速通过）
_PAW_CONFIG: dict[str, Any] = {
    "enabled": True,
    "bits": 16,
    "worker_type": "wasm",  # wasm | native
    "token_ttl_sec": 600,
}

# 单进程轻量防重放缓存：{ seed: exp }
_USED_SEEDS: dict[str, float] = {}


def _signing_key() -> bytes:
    secret = get_settings().jwt_secret_key or "dict-horizon-paw-fallback-key"
    return hashlib.sha256(f"paw-hmac:{secret}".encode("utf-8")).digest()


def _sign_payload(kind: str, payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_signing_key(), f"{kind}.{b64}".encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{kind}_{b64}.{sig}"


def _verify_signed_payload(kind: str, token: str) -> dict[str, Any] | None:
    prefix = f"{kind}_"
    if not token or not token.startswith(prefix) or "." not in token:
        return None
    body, sig = token[len(prefix):].rsplit(".", 1)
    expected = hmac.new(_signing_key(), f"{kind}.{body}".encode("ascii"), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        padded = body + "=" * (-len(body) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:  # noqa: BLE001
        return None


def _ua_hash(request: Request) -> str:
    ua = (request.headers.get("User-Agent") or "").strip()
    return hashlib.sha256(ua.encode("utf-8")).hexdigest()[:16]


def _has_leading_zero_bits(digest: bytes, bits: int) -> bool:
    if bits <= 0:
        return True
    remaining = bits
    for byte in digest:
        if remaining <= 0:
            return True
        if remaining >= 8:
            if byte != 0:
                return False
            remaining -= 8
        else:
            mask = (0xFF << (8 - remaining)) & 0xFF
            return (byte & mask) == 0
    return remaining <= 0


def _prune_used() -> None:
    now = time.time()
    for seed in [k for k, exp in _USED_SEEDS.items() if exp < now]:
        _USED_SEEDS.pop(seed, None)


def is_paw_token_valid(request: Request) -> bool:
    if not _PAW_CONFIG["enabled"]:
        return True
    tok = (request.headers.get("X-Paw-Token") or "").strip()
    rec = _verify_signed_payload("pawtok", tok)
    if not rec:
        return False
    if float(rec.get("exp") or 0) < time.time():
        return False
    return str(rec.get("ua_hash") or "") == _ua_hash(request)


@router.get("/config", response_model=ApiResponse[dict[str, Any]])
async def get_paw_config(request: Request) -> ApiResponse[dict[str, Any]]:
    return ApiResponse(
        data={
            **_PAW_CONFIG,
            "verified": is_paw_token_valid(request),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdatePawConfigRequest(BaseModel):
    enabled: bool | None = None
    bits: int | None = None
    worker_type: str | None = None


@router.put("/config", response_model=ApiResponse[dict[str, Any]])
async def update_paw_config(
    payload: UpdatePawConfigRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    if payload.enabled is not None:
        _PAW_CONFIG["enabled"] = bool(payload.enabled)
    if payload.bits is not None:
        _PAW_CONFIG["bits"] = max(8, min(22, int(payload.bits)))
    if payload.worker_type in ("wasm", "native"):
        _PAW_CONFIG["worker_type"] = payload.worker_type

    write_audit_log(
        db,
        action="paw_config_update",
        resource_type="pow_shield",
        resource_id="global",
        detail=_PAW_CONFIG,
        user=current_user,
        request=request,
    )
    return ApiResponse(data=dict(_PAW_CONFIG), request_id=getattr(request.state, "request_id", ""))


class PawChallengeRequest(BaseModel):
    scope: str = "dict-horizon:login"


@router.post("/challenge", response_model=ApiResponse[dict[str, Any]])
async def create_paw_challenge(
    payload: PawChallengeRequest,
    request: Request,
) -> ApiResponse[dict[str, Any]]:
    """签发无状态 HMAC 签名 PoW 挑战任务（支持 Gunicorn/Uvicorn 多进程 Worker）"""
    _prune_used()
    seed = secrets.token_hex(16)
    exp = int(time.time()) + 300
    bits = int(_PAW_CONFIG["bits"])
    scope = (payload.scope or "dict-horizon:login").strip()[:64]
    uh = _ua_hash(request)

    task_id = _sign_payload(
        "paw",
        {
            "seed": seed,
            "exp": exp,
            "bits": bits,
            "scope": scope,
            "ua_hash": uh,
        },
    )

    return ApiResponse(
        data={
            "enabled": bool(_PAW_CONFIG["enabled"]),
            "task_id": task_id,
            "seed": seed,
            "exp": exp,
            "bits": bits,
            "scope": scope,
            "ua_hash": uh,
            "worker_type": _PAW_CONFIG["worker_type"],
            "prefix": f"v1|{seed}|{exp}|{bits}|{scope}|{uh}|",
        },
        request_id=getattr(request.state, "request_id", ""),
    )


class PawVerifyRequest(BaseModel):
    task_id: str
    nonce: str


@router.post("/verify", response_model=ApiResponse[dict[str, Any]])
async def verify_paw_solution(
    payload: PawVerifyRequest,
    request: Request,
) -> ApiResponse[dict[str, Any]]:
    """无状态校验前端算出的 nonce，并签发跨 Worker 通用的 HMAC 通行令牌"""
    _prune_used()
    rec = _verify_signed_payload("paw", payload.task_id.strip())
    if not rec:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="人机验证任务无效或已过期，请重试",
        )
    exp = float(rec.get("exp") or 0)
    if exp < time.time():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="人机验证已超时，请重试",
        )
    seed = str(rec.get("seed") or "")
    if seed in _USED_SEEDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="人机验证任务已使用，请刷新重试",
        )
    uh = str(rec.get("ua_hash") or "")
    if uh != _ua_hash(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="浏览器环境不一致，人机验证未通过",
        )

    bits = int(rec.get("bits") or 16)
    scope = str(rec.get("scope") or "dict-horizon:login")
    nonce_str = payload.nonce.strip()
    prefix = f"v1|{seed}|{int(exp)}|{bits}|{scope}|{uh}|"
    digest = hashlib.sha256((prefix + nonce_str).encode("utf-8")).digest()

    if not _has_leading_zero_bits(digest, bits):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="人机验证校验未通过，请重试",
        )

    _USED_SEEDS[seed] = exp
    ttl = int(_PAW_CONFIG["token_ttl_sec"])
    paw_token = _sign_payload(
        "pawtok",
        {
            "ua_hash": uh,
            "exp": int(time.time()) + ttl,
            "jti": secrets.token_hex(8),
        },
    )
    return ApiResponse(
        data={
            "verified": True,
            "paw_token": paw_token,
            "digest_hex": digest.hex(),
            "bits": bits,
            "expires_in": ttl,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
