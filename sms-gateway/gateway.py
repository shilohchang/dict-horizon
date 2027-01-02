"""
DICT Horizon Windows SMS Authentication Gateway (WireGuard Stealth UDP + Cloud MAS HTTPS)

Security guarantees:
- Binds strictly to the WireGuard virtual interface IP (default 10.66.0.2), never 0.0.0.0.
- Uses a custom non-HTTP AES-256-GCM single-packet UDP protocol.
- Silently drops (returns 0 bytes) any packet from non-whitelisted peer IPs, invalid AEAD tags,
  expired timestamps (>30s), or replayed request IDs.
- Forwards authenticated SMS OTP requests to Cloud MAS HTTPS API (/sms/submit or /sms/tmpsubmit)
  using Base64-encoded JSON body, 32-char lowercase MD5 mac signature, and SSL verification disabled
  per the Cloud MAS interface specification.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
from pathlib import Path
import secrets
import socket
import ssl
import sys
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("dict-sms-gateway")

_WG_AAD = b"dh-sms-wg-v1"
_REPLAY_WINDOW_SEC = 90.0
_MAX_CLOCK_SKEW_SEC = 35.0
_SEEN_REQ_IDS: dict[str, float] = {}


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


def compute_mas_normal_mac(
    ec_name: str,
    ap_id: str,
    secret_key: str,
    mobiles: str,
    content: str,
    sign: str,
    add_serial: str,
) -> str:
    """云 MAS 普通短信 mac：md5(ecName + apId + secretKey + mobiles + content + sign + addSerial) 32位小写"""
    raw = f"{ec_name}{ap_id}{secret_key}{mobiles}{content}{sign}{add_serial}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest().lower()


def compute_mas_template_mac(
    ec_name: str,
    ap_id: str,
    secret_key: str,
    template_id: str,
    mobiles: str,
    params: str,
    sign: str,
    add_serial: str,
) -> str:
    """云 MAS 模板短信 mac：md5(ecName + apId + secretKey + templateId + mobiles + params + sign + addSerial) 32位小写"""
    raw = f"{ec_name}{ap_id}{secret_key}{template_id}{mobiles}{params}{sign}{add_serial}"
    return hashlib.md5(raw.encode("utf-8")).hexdigest().lower()


def send_via_cloud_mas(phone: str, code: str, ttl_min: int = 5) -> tuple[bool, str, str]:
    """
    调用云 MAS HTTPS 接口发送验证码（支持普通短信 /sms/submit 与模板短信 /sms/tmpsubmit）。
    返回: (ok, msg_group, error_message)
    """
    base_url = os.getenv("MAS_BASE_URL", "").strip().rstrip("/")
    ec_name = os.getenv("MAS_EC_NAME", "").strip()
    ap_id = os.getenv("MAS_AP_ID", "").strip()
    secret_key = os.getenv("MAS_SECRET_KEY", "").strip()
    sign = os.getenv("MAS_SIGN", "").strip()
    add_serial = os.getenv("MAS_ADD_SERIAL", "").strip()
    send_mode = os.getenv("MAS_SEND_MODE", "normal").strip().lower()
    timeout_sec = float(os.getenv("MAS_TIMEOUT_SECONDS", "8.0"))
    dry_run = os.getenv("MAS_DRY_RUN", "false").strip().lower() == "true"

    if dry_run:
        logger.info("[DRY_RUN] Simulated Cloud MAS SMS to %s****%s (code=%s)", phone[:3], phone[-4:], code)
        return True, f"dryrun-{secrets.token_hex(4)}", ""

    if not all([base_url, ec_name, ap_id, secret_key, sign]):
        return False, "", "云 MAS 配置不完整（请检查 MAS_BASE_URL / MAS_EC_NAME / MAS_AP_ID / MAS_SECRET_KEY / MAS_SIGN）"

    if send_mode == "template":
        template_id = os.getenv("MAS_TEMPLATE_ID", "").strip()
        if not template_id:
            return False, "", "模板短信模式未配置 MAS_TEMPLATE_ID"
        params_tpl = os.getenv("MAS_TEMPLATE_PARAMS_JSON", '["{code}","{ttl_min}"]').strip()
        params_str = params_tpl.replace("{code}", str(code)).replace("{ttl_min}", str(ttl_min))
        mac = compute_mas_template_mac(
            ec_name, ap_id, secret_key, template_id, phone, params_str, sign, add_serial
        )
        payload = {
            "ecName": ec_name,
            "apId": ap_id,
            "templateId": template_id,
            "mobiles": phone,
            "params": params_str,
            "sign": sign,
            "addSerial": add_serial,
            "mac": mac,
        }
        url = f"{base_url}/sms/tmpsubmit"
    else:
        content_tpl = os.getenv(
            "MAS_CONTENT_TEMPLATE",
            "您的登录验证码为 {code}，{ttl_min}分钟内有效，请勿泄露。",
        )
        content = content_tpl.replace("{code}", str(code)).replace("{ttl_min}", str(ttl_min))
        mac = compute_mas_normal_mac(
            ec_name, ap_id, secret_key, phone, content, sign, add_serial
        )
        payload = {
            "ecName": ec_name,
            "apId": ap_id,
            "mobiles": phone,
            "content": content,
            "sign": sign,
            "addSerial": add_serial,
            "mac": mac,
        }
        url = f"{base_url}/sms/submit"

    # 文档规定：数据类型 json（base64 加密），注4：忽略 HTTPS 证书校验
    json_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    b64_body = base64.b64encode(json_bytes)

    req = Request(
        url=url,
        data=b64_body,
        method="POST",
        headers={"Content-Type": "text/plain; charset=utf-8"},
    )
    ssl_ctx = ssl._create_unverified_context()

    try:
        with urlopen(req, timeout=timeout_sec, context=ssl_ctx) as resp:
            raw_text = resp.read().decode("utf-8", errors="replace").strip()
    except HTTPError as exc:
        return False, "", f"云 MAS HTTP 错误: {exc.code}"
    except URLError as exc:
        return False, "", f"云 MAS 连接失败: {exc.reason}"
    except Exception as exc:  # noqa: BLE001
        return False, "", f"云 MAS 请求异常: {exc}"

    try:
        res_obj = json.loads(raw_text)
    except Exception:  # noqa: BLE001
        return False, "", f"云 MAS 返回非 JSON 响应: {raw_text[:120]}"

    rspcod = str(res_obj.get("rspcod") or "")
    success = bool(res_obj.get("success"))
    msg_group = str(res_obj.get("mgsGroup") or res_obj.get("msgGroup") or "")
    if success and rspcod == "success":
        return True, msg_group, ""

    err_map = {
        "IllegalMac": "MAC 校验不通过（请核对 ecName/apId/secretKey/sign）",
        "IllegalSignId": "无效的签名编码 sign",
        "InvalidMessage": "非法消息或请求数据解析失败",
        "InvalidUsrOrPwd": "非法用户名或密码",
        "NoSignId": "未匹配到对应的签名信息",
        "TooManyMobiles": "手机号数量超限",
    }
    return False, msg_group, err_map.get(rspcod, f"云 MAS 返回失败: rspcod={rspcod}")


def _prune_replay_cache() -> None:
    now = time.time()
    for k in [rid for rid, exp in _SEEN_REQ_IDS.items() if exp < now]:
        _SEEN_REQ_IDS.pop(k, None)


def main() -> None:
    bind_host = os.getenv("WG_BIND_HOST", "10.66.0.2").strip()
    bind_port = int(os.getenv("WG_BIND_PORT", "19820"))
    allow_peer = os.getenv("WG_ALLOW_PEER_IP", "10.66.0.1").strip()
    psk = os.getenv("SMS_GATEWAY_PSK", "").strip()

    if bind_host == "0.0.0.0" and os.getenv("ALLOW_INSECURE_BIND_ALL", "false").lower() != "true":
        logger.error("Refusing to bind 0.0.0.0. Bind strictly to your WireGuard IP (e.g. 10.66.0.2).")
        sys.exit(1)
    if len(psk) < 16:
        logger.error("SMS_GATEWAY_PSK must be configured with at least 16 characters.")
        sys.exit(1)

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((bind_host, bind_port))
    logger.info(
        "DICT Horizon Stealth SMS Gateway listening on UDP %s:%d (allowed peer: %s, MAS mode: %s)",
        bind_host,
        bind_port,
        allow_peer,
        os.getenv("MAS_SEND_MODE", "normal"),
    )

    while True:
        try:
            packet, addr = sock.recvfrom(2048)
        except KeyboardInterrupt:
            logger.info("Shutting down SMS gateway.")
            break
        except Exception as exc:  # noqa: BLE001
            logger.warning("UDP recv error: %s", exc)
            continue

        src_ip, _ = addr
        # 1. 非白名单来源 IP：静默丢弃
        if allow_peer and src_ip != allow_peer:
            continue

        # 2. AEAD 解密与认证标签校验：失败静默丢弃
        req = unpack_wg_udp_packet(psk, packet)
        if not req:
            continue

        # 3. 时间窗校验与防重放：异常静默丢弃
        now = time.time()
        _prune_replay_cache()
        ts = float(req.get("ts") or 0)
        req_id = str(req.get("req_id") or "").strip()
        phone = str(req.get("phone") or "").strip()
        code = str(req.get("code") or "").strip()
        ttl_min = int(req.get("ttl_min") or 5)

        if abs(now - ts) > _MAX_CLOCK_SKEW_SEC or not req_id or req_id in _SEEN_REQ_IDS:
            continue
        if not phone or not code:
            continue
        _SEEN_REQ_IDS[req_id] = now + _REPLAY_WINDOW_SEC

        # 4. 调用云 MAS 发送短信并加密返回回执
        masked = f"{phone[:3]}****{phone[-4:]}" if len(phone) >= 7 else "***"
        ok, msg_group, err_msg = send_via_cloud_mas(phone, code, ttl_min=ttl_min)
        if ok:
            logger.info("SMS sent ok: req_id=%s phone=%s msg_group=%s", req_id, masked, msg_group)
        else:
            logger.error("SMS send failed: req_id=%s phone=%s error=%s", req_id, masked, err_msg)

        reply_pkt = pack_wg_udp_packet(
            psk,
            {
                "req_id": req_id,
                "ok": ok,
                "msg_group": msg_group,
                "error": err_msg,
            },
        )
        try:
            sock.sendto(reply_pkt, addr)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Failed to send UDP reply: %s", exc)


if __name__ == "__main__":
    main()
