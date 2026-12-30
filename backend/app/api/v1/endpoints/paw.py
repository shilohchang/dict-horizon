from __future__ import annotations

import hashlib
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, require_permissions
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.services.risk_control import get_client_ip

router = APIRouter(prefix="/paw", tags=["CatPaw PoW Shield"])

# CatPaw 运行期配置（默认开启，16-bit 在 WASM 多线程下约 0.2~0.8s 完成）
_PAW_CONFIG: dict[str, Any] = {
    "enabled": True,
    "bits": 20,
    "worker_type": "wasm",  # wasm | native
    "token_ttl_sec": 600,
}

# 待校验挑战任务：{ task_id: { seed, exp, bits, scope, ua_hash, client_ip, created_at } }
_PAW_TASKS: dict[str, dict[str, Any]] = {}

# 已通过验证的通行令牌：{ paw_token: { ua_hash, client_ip, expires_at } }
_PAW_TOKENS: dict[str, dict[str, Any]] = {}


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


def _prune_expired() -> None:
    now = time.time()
    for tid in [k for k, v in _PAW_TASKS.items() if v["exp"] < now]:
        _PAW_TASKS.pop(tid, None)
    for tok in [k for k, v in _PAW_TOKENS.items() if v["expires_at"] < now]:
        _PAW_TOKENS.pop(tok, None)


def is_paw_token_valid(request: Request) -> bool:
    if not _PAW_CONFIG["enabled"]:
        return True
    _prune_expired()
    tok = (request.headers.get("X-Paw-Token") or "").strip()
    if not tok:
        return False
    rec = _PAW_TOKENS.get(tok)
    if not rec or rec["expires_at"] < time.time():
        return False
    return rec["ua_hash"] == _ua_hash(request)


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
        resource_type="catpaw_shield",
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
    """签发 CatPaw WASM PoW 挑战任务（兼容 catpaw.worker.min.js 的 v1 前缀协议）"""
    _prune_expired()
    task_id = f"paw_{secrets.token_hex(12)}"
    seed = secrets.token_hex(16)
    exp = int(time.time()) + 180
    bits = int(_PAW_CONFIG["bits"])
    scope = (payload.scope or "dict-horizon:login").strip()[:64]
    uh = _ua_hash(request)
    ip = get_client_ip(request)

    _PAW_TASKS[task_id] = {
        "seed": seed,
        "exp": exp,
        "bits": bits,
        "scope": scope,
        "ua_hash": uh,
        "client_ip": ip,
        "created_at": time.time(),
    }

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
    """校验前端 CatPaw WASM Worker 算出的 nonce 是否满足 SHA-256 前导零要求"""
    _prune_expired()
    rec = _PAW_TASKS.pop(payload.task_id.strip(), None)
    if not rec:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CatPaw 挑战任务不存在或已过期，请刷新重试",
        )
    if rec["exp"] < time.time():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CatPaw 挑战已超时，请重试",
        )
    if rec["ua_hash"] != _ua_hash(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CatPaw 浏览器指纹不一致，验证被拒绝",
        )

    nonce_str = payload.nonce.strip()
    prefix = f"v1|{rec['seed']}|{rec['exp']}|{rec['bits']}|{rec['scope']}|{rec['ua_hash']}|"
    digest = hashlib.sha256((prefix + nonce_str).encode("utf-8")).digest()

    if not _has_leading_zero_bits(digest, int(rec["bits"])):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CatPaw 工作量证明校验未通过",
        )

    paw_token = f"pawtok_{secrets.token_urlsafe(24)}"
    ttl = int(_PAW_CONFIG["token_ttl_sec"])
    _PAW_TOKENS[paw_token] = {
        "ua_hash": rec["ua_hash"],
        "client_ip": get_client_ip(request),
        "expires_at": time.time() + ttl,
    }
    return ApiResponse(
        data={
            "verified": True,
            "paw_token": paw_token,
            "digest_hex": digest.hex(),
            "bits": rec["bits"],
            "expires_in": ttl,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
