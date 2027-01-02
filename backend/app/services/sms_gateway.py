from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import math
import secrets
import socket
import time
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

logger = logging.getLogger("dict-horizon.sms")

_WG_AAD = b"dh-sms-wg-v1"

# 人体工学左手 + 右手安全键位（监听物理 event.code，不受大小写与中文输入法影响）
_LEFT_KEYS: list[tuple[str, str]] = [
    ("KeyA", "A"),
    ("KeyS", "S"),
    ("KeyD", "D"),
    ("KeyF", "F"),
]
_RIGHT_KEYS: list[tuple[str, str]] = [
    ("KeyJ", "J"),
    ("KeyK", "K"),
    ("KeyL", "L"),
]

# 防重放、冷却与日配额缓存
_USED_BEHAVIORS: dict[str, float] = {}
_USED_SMS_NONCES: dict[str, float] = {}
_SMS_COOLDOWN: dict[str, float] = {}
_SMS_DAILY_PHONE: dict[str, list[float]] = {}
_SMS_DAILY_IP: dict[str, list[float]] = {}

SMS_DAILY_LIMIT_PER_PHONE = 10
SMS_DAILY_LIMIT_PER_IP = 25


def _hmac_key(purpose: str) -> bytes:
    secret = get_settings().jwt_secret_key or "dict-horizon-fallback-key"
    return hashlib.sha256(f"{purpose}:{secret}".encode("utf-8")).digest()


def _sign_token(kind: str, payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_hmac_key(kind), f"{kind}.{b64}".encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{kind}_{b64}.{sig}"


def _verify_token(kind: str, token: str) -> dict[str, Any] | None:
    prefix = f"{kind}_"
    if not token or not token.startswith(prefix) or "." not in token:
        return None
    body, sig = token[len(prefix):].rsplit(".", 1)
    expected = hmac.new(_hmac_key(kind), f"{kind}.{body}".encode("ascii"), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        padded = body + "=" * (-len(body) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:  # noqa: BLE001
        return None


def _prune_caches() -> None:
    now = time.time()
    for store in (_USED_BEHAVIORS, _USED_SMS_NONCES, _SMS_COOLDOWN):
        for k in [key for key, exp in store.items() if exp < now]:
            store.pop(k, None)
    day_ago = now - 86400.0
    for qstore in (_SMS_DAILY_PHONE, _SMS_DAILY_IP):
        for k in list(qstore.keys()):
            kept = [t for t in qstore[k] if t >= day_ago]
            if kept:
                qstore[k] = kept
            else:
                qstore.pop(k, None)


# ============================================================================
# 1. 无状态键鼠/触控多模态行为验证挑战与服务端动力学评分（支持多 Worker）
# ============================================================================
def generate_behavior_challenge(mode: str = "desktop", ttl_seconds: int = 180) -> dict[str, Any]:
    _prune_caches()
    norm_mode = "mobile" if mode == "mobile" else "desktop"
    nonce = secrets.token_hex(10)
    exp = int(time.time()) + ttl_seconds
    target_pct = 62 + secrets.randbelow(25)  # 62% ~ 86%

    if norm_mode == "desktop":
        k1_code, k1_label = secrets.choice(_LEFT_KEYS)
        k2_code, k2_label = secrets.choice(_RIGHT_KEYS)
        key_codes = [k1_code, k2_code]
        key_labels = [k1_label, k2_label]
    else:
        key_codes = []
        key_labels = []

    challenge_id = _sign_token(
        "beh",
        {
            "n": nonce,
            "m": norm_mode,
            "kc": key_codes,
            "tp": target_pct,
            "exp": exp,
        },
    )
    return {
        "challenge_id": challenge_id,
        "mode": norm_mode,
        "key_codes": key_codes,
        "key_labels": key_labels,
        "target_pct": target_pct,
        "tolerance_pct": 7,
        "hold_ms_min": 180 if norm_mode == "mobile" else 0,
        "expires_in": ttl_seconds,
    }


def verify_behavior_challenge(
    challenge_id: str,
    proof: dict[str, Any],
) -> tuple[bool, int, list[str], str]:
    """
    服务端行为轨迹动力学核验，返回 (interaction_ok, human_score, anomaly_rule_codes, interaction_error)。
    - 基础交互错误（未拖进目标区/过期/未按住键）返回 interaction_ok=False；
    - 机器特征异常（合成事件、零错峰、匀速直线零抖动）只收集到 anomaly_rule_codes，由调用方在后台静默记录并累计风控分，不立即暴露给前端。
    """
    _prune_caches()
    rec = _verify_token("beh", (challenge_id or "").strip())
    if not rec:
        return False, 0, [], "验证已失效，请重试"
    exp = float(rec.get("exp") or 0)
    if exp < time.time():
        return False, 0, [], "验证已过期，请重试"
    nonce = str(rec.get("n") or "")
    if not nonce or nonce in _USED_BEHAVIORS:
        return False, 0, [], "验证已失效，请重试"

    if not isinstance(proof, dict):
        return False, 0, [], "请完成拖动验证"

    mode = str(rec.get("m") or "desktop")
    expected_codes = list(rec.get("kc") or [])
    target_pct = float(rec.get("tp") or 75)

    score = 100
    anomalies: list[str] = []

    # 1. 基础交互完整性校验（面向用户的正常操作引导）
    if mode == "desktop":
        pressed_codes = [str(c) for c in (proof.get("pressed_codes") or [])]
        if not all(kc in pressed_codes for kc in expected_codes):
            return False, 20, [], "请按住指定按键后完成拖动"
        if not bool(proof.get("keys_held_during_drag")):
            return False, 25, [], "拖动期间请保持按键不松开"
    else:
        hold_ms = float(proof.get("hold_ms") or 0)
        if hold_ms < 140:
            return False, 25, [], "请先长按滑块后再拖动"

    final_pct = float(proof.get("final_pct") or 0)
    if abs(final_pct - target_pct) > 8.5:
        return False, 30, [], "请将滑块拖至目标区域内"

    points = proof.get("points") or []
    if not isinstance(points, list) or len(points) < 4:
        return False, 20, [], "请完整拖动滑块至目标区域"

    # 2. 以下为静默风控特征识别（不直接弹窗报错，仅返回 anomaly_rule_codes 供后台静默扣分累计）
    if int(proof.get("untrusted_events") or 0) > 0:
        score -= 40
        anomalies.append("behavior_untrusted_event")

    if mode == "desktop":
        key_delta_ms = abs(float(proof.get("key_delta_ms") or 0))
        key_to_drag_ms = float(proof.get("key_to_drag_ms") or 0)
        if key_delta_ms == 0.0 or key_to_drag_ms < 20:
            score -= 25
            anomalies.append("behavior_key_timing")

    duration_ms = float(proof.get("duration_ms") or 0)
    if duration_ms < 220 or duration_ms > 20000:
        score -= 25
        anomalies.append("behavior_bot_drag")

    speeds: list[float] = []
    ys: list[float] = []
    prev_t: float | None = None
    prev_x: float | None = None
    for pt in points[:160]:
        if not isinstance(pt, dict):
            continue
        t = float(pt.get("t") or 0)
        x = float(pt.get("x") or 0)
        y = float(pt.get("y") or 0)
        ys.append(y)
        if prev_t is not None and prev_x is not None:
            dt = t - prev_t
            if dt > 0:
                speeds.append((x - prev_x) / dt)
        prev_t, prev_x = t, x

    if len(speeds) >= 4:
        mean_spd = sum(speeds) / len(speeds)
        variance = sum((s - mean_spd) ** 2 for s in speeds) / len(speeds)
        std_spd = math.sqrt(variance)
        y_span = (max(ys) - min(ys)) if ys else 0.0
        if std_spd < 0.015 or (y_span < 0.5 and len(points) >= 10):
            score -= 35
            if "behavior_bot_drag" not in anomalies:
                anomalies.append("behavior_bot_drag")

    _USED_BEHAVIORS[nonce] = exp
    return True, max(0, score), anomalies, ""


# ============================================================================
# 2. 冷却、日配额与无状态短信 OTP 签发/校验（跨多 Worker 兼容）
# ============================================================================
def check_sms_limits(username: str, phone: str, client_ip: str) -> tuple[bool, int, str]:
    _prune_caches()
    key = f"{username}:{phone}"
    until = _SMS_COOLDOWN.get(key, 0.0)
    remain = int(until - time.time())
    if remain > 0:
        return False, remain, f"请 {remain} 秒后再试"

    if len(_SMS_DAILY_PHONE.get(phone, [])) >= SMS_DAILY_LIMIT_PER_PHONE:
        return False, 0, "今日短信发送次数已达上限"

    if client_ip and len(_SMS_DAILY_IP.get(client_ip, [])) >= SMS_DAILY_LIMIT_PER_IP:
        return False, 0, "当前网络请求过于频繁，请明日再试"

    return True, 0, ""


def mark_sms_sent(username: str, phone: str, client_ip: str, cooldown_sec: int) -> None:
    now = time.time()
    _SMS_COOLDOWN[f"{username}:{phone}"] = now + cooldown_sec
    _SMS_DAILY_PHONE.setdefault(phone, []).append(now)
    if client_ip:
        _SMS_DAILY_IP.setdefault(client_ip, []).append(now)


def issue_sms_otp_token(username: str, phone: str, code: str, ttl_seconds: int = 300) -> str:
    nonce = secrets.token_hex(10)
    exp = int(time.time()) + ttl_seconds
    p_hash = hashlib.sha256(phone.encode("utf-8")).hexdigest()[:16]
    c_hash = hashlib.sha256(f"{nonce}:{code}".encode("utf-8")).hexdigest()[:24]
    return _sign_token(
        "smsotp",
        {"u": username, "p": p_hash, "c": c_hash, "n": nonce, "exp": exp},
    )


def verify_sms_otp_token(
    sms_token: str,
    username: str,
    phone: str,
    user_code: str,
) -> tuple[bool, str]:
    _prune_caches()
    rec = _verify_token("smsotp", (sms_token or "").strip())
    if not rec:
        return False, "请先获取短信验证码"
    exp = float(rec.get("exp") or 0)
    if exp < time.time():
        return False, "短信验证码已过期，请重新获取"
    nonce = str(rec.get("n") or "")
    if not nonce or nonce in _USED_SMS_NONCES:
        return False, "短信验证码已失效，请重新获取"
    if str(rec.get("u") or "") != username:
        return False, "短信验证码无效"
    p_hash = hashlib.sha256(phone.encode("utf-8")).hexdigest()[:16]
    if str(rec.get("p") or "") != p_hash:
        return False, "短信验证码无效"
    c_hash = hashlib.sha256(f"{nonce}:{(user_code or '').strip()}".encode("utf-8")).hexdigest()[:24]
    if not hmac.compare_digest(c_hash, str(rec.get("c") or "")):
        return False, "短信验证码错误"
    _USED_SMS_NONCES[nonce] = exp
    return True, ""


# ============================================================================
# 3. WireGuard 隧道内 AES-256-GCM 加密 UDP 单包客户端
# ============================================================================
def derive_wg_aead_key(psk: str) -> bytes:
    return hashlib.sha256(f"dh-sms-wg-key-v1:{psk}".encode("utf-8")).digest()


def pack_wg_udp_packet(psk: str, payload: dict[str, Any]) -> bytes:
    key = derive_wg_aead_key(psk)
    nonce = secrets.token_bytes(12)
    plaintext = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ct = AESGCM(key).encrypt(nonce, plaintext, _WG_AAD)
    return nonce + ct


def unpack_wg_udp_packet(psk: str, packet: bytes) -> dict[str, Any] | None:
    if len(packet) < 32 or len(packet) > 2048:
        return None
    key = derive_wg_aead_key(psk)
    nonce, ct = packet[:12], packet[12:]
    try:
        raw = AESGCM(key).decrypt(nonce, ct, _WG_AAD)
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:  # noqa: BLE001
        return None


def send_sms_via_gateway(phone: str, code: str, ttl_seconds: int = 300) -> dict[str, Any]:
    """
    通过 WireGuard 隧道向 Windows 短信网关发送 AES-256-GCM 加密 UDP 单包并等待加密回执。
    内部配置与网络错误仅记录日志，不直接向客户端暴露敏感配置项名称。
    """
    settings = get_settings()
    psk = (settings.sms_gateway_psk or "").strip()
    if not psk or len(psk) < 16:
        logger.error("SMS gateway PSK is not configured or shorter than 16 chars.")
        raise RuntimeError("短信服务暂不可用，请稍后重试")

    req_id = secrets.token_hex(12)
    payload = {
        "v": 1,
        "ts": int(time.time()),
        "req_id": req_id,
        "phone": phone,
        "code": code,
        "ttl_min": max(1, ttl_seconds // 60),
    }
    packet = pack_wg_udp_packet(psk, payload)

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(float(settings.sms_gateway_timeout_seconds))
    try:
        sock.sendto(packet, (settings.sms_gateway_host, int(settings.sms_gateway_port)))
        resp_bytes, _ = sock.recvfrom(2048)
    except socket.timeout as exc:
        logger.error("SMS gateway UDP timeout (%s:%s)", settings.sms_gateway_host, settings.sms_gateway_port)
        raise RuntimeError("短信发送超时，请稍后重试") from exc
    except OSError as exc:
        logger.error("SMS gateway UDP OS error: %s", exc)
        raise RuntimeError("短信服务暂不可用，请稍后重试") from exc
    finally:
        sock.close()

    resp = unpack_wg_udp_packet(psk, resp_bytes)
    if not resp or resp.get("req_id") != req_id:
        logger.error("SMS gateway invalid encrypted reply for req_id=%s", req_id)
        raise RuntimeError("短信服务异常，请稍后重试")
    if not resp.get("ok"):
        logger.error("SMS gateway upstream failed: %s", resp.get("error"))
        raise RuntimeError("短信发送失败，请稍后重试")

    return {
        "ok": True,
        "mode": "wg_udp",
        "msg_group": str(resp.get("msg_group") or ""),
    }
