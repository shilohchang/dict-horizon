from __future__ import annotations

import ipaddress
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException, Request, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.models.entities import (
    BannedFingerprint,
    RiskEvent,
    SysUser,
    UserRiskProfile,
)
from app.services.audit import write_audit_log

BAN_DISPLAY_MESSAGE = "Your orgnazition has been disabled."
BAN_DETAIL_PREFIX = "ACCOUNT_DISABLED::"
BAN_SCORE_THRESHOLD = 40
BAN_VIOLATION_COUNT_THRESHOLD = 3

# 自动封号总开关（开启后：单次行为异常仅后台静默记录扣分；累计异常 >= 3 次或风控分 <= 40 时自动封号并踢下线）
_RISK_SETTINGS: dict[str, bool] = {
    "auto_ban_enabled": True,
}


def get_risk_settings() -> dict[str, bool]:
    return dict(_RISK_SETTINGS)


def set_auto_ban_enabled(enabled: bool) -> dict[str, bool]:
    _RISK_SETTINGS["auto_ban_enabled"] = bool(enabled)
    return dict(_RISK_SETTINGS)

# 实时高频请求滑动窗口（疑似爬虫监测）
_REQUEST_TIMESTAMPS: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=120))

CRAWLER_UA_SIGNATURES = (
    "python-requests",
    "python-urllib",
    "scrapy",
    "curl/",
    "wget/",
    "httpclient",
    "go-http-client",
    "selenium",
    "playwright",
    "puppeteer",
    "headlesschrome",
    "phantomjs",
    "spider",
    "crawler",
    "bot/",
)

AI_ASSISTANT_SIGNATURES = (
    "openai",
    "chatgpt",
    "claude",
    "anthropic",
    "gemini-agent",
    "autogpt",
    "langchain",
    "browser-use",
    "computer-use",
    "ai-assistant",
    "mcp-client",
)

RISK_RULES: dict[str, dict[str, Any]] = {
    "overseas_ip": {
        "name": "海外 IP 地址登录",
        "delta": -40,
        "severity": "critical",
        "auto_ban": False,
    },
    "remote_login": {
        "name": "异地登录异常",
        "delta": -30,
        "severity": "high",
        "auto_ban": False,
    },
    "non_cmcc_network": {
        "name": "非运营商信任网络登录",
        "delta": -20,
        "severity": "medium",
        "auto_ban": False,
    },
    "suspected_crawler": {
        "name": "疑似爬虫自动化抓取",
        "delta": -35,
        "severity": "critical",
        "auto_ban": False,
    },
    "suspected_ai_assistant": {
        "name": "疑似自动化助手接管操作",
        "delta": -35,
        "severity": "critical",
        "auto_ban": False,
    },
    "auto_clicker": {
        "name": "鼠标连点器/高频异常点击",
        "delta": -25,
        "severity": "high",
        "auto_ban": False,
    },
    "behavior_untrusted_event": {
        "name": "检测到非原生/合成交互事件",
        "delta": -30,
        "severity": "critical",
        "auto_ban": False,
    },
    "behavior_bot_drag": {
        "name": "拖动轨迹呈现机器匀速或零抖动特征",
        "delta": -25,
        "severity": "high",
        "auto_ban": False,
    },
    "behavior_key_timing": {
        "name": "键盘按键触发时序呈现机器同步特征",
        "delta": -20,
        "severity": "medium",
        "auto_ban": False,
    },
    "banned_device_assoc": {
        "name": "使用已封禁账号关联设备登录",
        "delta": -30,
        "severity": "high",
        "auto_ban": False,
    },
    "banned_ip_assoc": {
        "name": "使用已封禁账号关联 IP 登录",
        "delta": -20,
        "severity": "high",
        "auto_ban": False,
    },
}


def build_ban_detail_message(db: Session, profile: UserRiskProfile) -> str:
    """构造对外封禁提示（不暴露任何风控评分、阈值或次数，仅说明包括但不限于具体原因）"""
    reason = (profile.ban_reason or "").strip()
    if reason and "评分" not in reason and "分（" not in reason and "检测到" not in reason:
        if "包括但不限于" in reason:
            return f"{BAN_DETAIL_PREFIX}{reason}"
        return f"{BAN_DETAIL_PREFIX}您的账号因触发系统安全合规策略已被限制登录，涉及原因包括但不限于：{reason}。"

    recent = db.execute(
        select(RiskEvent.rule_name)
        .where(RiskEvent.user_id == profile.user_id)
        .order_by(desc(RiskEvent.id))
        .limit(4)
    ).scalars().all()
    uniq = list(dict.fromkeys([r for r in recent if r]))[:3]
    if uniq:
        return f"{BAN_DETAIL_PREFIX}您的账号因触发系统安全合规策略已被限制登录，涉及原因包括但不限于：{'、'.join(uniq)}。"
    return f"{BAN_DETAIL_PREFIX}您的账号因触发系统安全合规策略已被限制登录，涉及原因包括但不限于：异常操作行为或违规使用行为。"


def get_client_ip(request: Request | None, risk_context: dict[str, Any] | None = None) -> str:
    if risk_context and risk_context.get("client_ip"):
        return str(risk_context["client_ip"]).strip()[:64]
    if request is None:
        return "127.0.0.1"
    xff = request.headers.get("X-Forwarded-For")
    if xff:
        return xff.split(",")[0].strip()[:64]
    xri = request.headers.get("X-Real-IP")
    if xri:
        return xri.strip()[:64]
    return (request.client.host if request.client else "127.0.0.1")[:64]


def get_device_fp(request: Request | None, risk_context: dict[str, Any] | None = None) -> str:
    if risk_context and risk_context.get("device_fp"):
        return str(risk_context["device_fp"]).strip()[:128]
    if request is not None:
        hdr = request.headers.get("X-Device-Fingerprint")
        if hdr:
            return hdr.strip()[:128]
    return ""


def _is_private_or_loopback_ip(ip_str: str) -> bool:
    if not ip_str or ip_str in ("localhost", "testclient"):
        return True
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local
    except ValueError:
        return False


def get_or_create_risk_profile(db: Session, user: SysUser) -> UserRiskProfile:
    profile = db.execute(
        select(UserRiskProfile).where(UserRiskProfile.user_id == user.id)
    ).scalar_one_or_none()
    if not profile:
        profile = UserRiskProfile(
            user_id=user.id,
            risk_score=0 if user.status == "disabled" else 100,
            status="disabled" if user.status == "disabled" else "active",
            ban_reason="账号已禁用" if user.status == "disabled" else "",
            known_ips_json=[],
            known_devices_json=[],
        )
        db.add(profile)
        db.flush()
    return profile


def _record_banned_fingerprint(
    db: Session,
    *,
    fp_type: str,
    fp_value: str,
    user: SysUser,
    reason: str,
) -> None:
    if not fp_value or fp_value in ("testclient",):
        return
    existing = db.execute(
        select(BannedFingerprint).where(
            BannedFingerprint.fp_type == fp_type,
            BannedFingerprint.fp_value == fp_value,
        )
    ).scalar_one_or_none()
    if existing:
        existing.is_active = True
        existing.source_user_id = user.id
        existing.source_username = user.username
        existing.reason = reason[:250]
    else:
        db.add(
            BannedFingerprint(
                fp_type=fp_type,
                fp_value=fp_value[:128],
                source_user_id=user.id,
                source_username=user.username,
                reason=reason[:250],
                is_active=True,
            )
        )


def apply_risk_violation(
    db: Session,
    *,
    user: SysUser,
    rule_code: str,
    client_ip: str = "",
    device_fp: str = "",
    ip_region: str = "",
    isp: str = "",
    user_agent: str = "",
    detail: dict[str, Any] | None = None,
    request: Request | None = None,
) -> tuple[UserRiskProfile, RiskEvent, bool]:
    """后台静默记录行为异常并扣分；当 24h 内累计异常 >= 阈值或综合评分 <= 阈值时自动封号并立即失效会话"""
    rule = RISK_RULES.get(
        rule_code,
        {"name": rule_code, "delta": -25, "severity": "high", "auto_ban": False},
    )
    profile = get_or_create_risk_profile(db, user)
    delta = int(rule["delta"])
    new_score = max(0, min(100, int(profile.risk_score) + delta))

    since_24h = datetime.utcnow() - timedelta(hours=24)
    recent_count = (
        db.execute(
            select(func.count(RiskEvent.id)).where(
                RiskEvent.user_id == user.id,
                RiskEvent.created_at >= since_24h,
            )
        ).scalar()
        or 0
    ) + 1

    should_ban = bool(_RISK_SETTINGS["auto_ban_enabled"]) and (
        bool(rule["auto_ban"])
        or (new_score <= BAN_SCORE_THRESHOLD)
        or (recent_count >= BAN_VIOLATION_COUNT_THRESHOLD)
    )

    profile.risk_score = new_score
    if client_ip:
        profile.last_login_ip = client_ip
    if device_fp:
        profile.last_device_fp = device_fp
    if ip_region:
        profile.last_login_region = ip_region
    if isp:
        profile.last_login_isp = isp

    action_taken = "ban" if should_ban else "deduct"
    if should_ban:
        prev_reasons = db.execute(
            select(RiskEvent.rule_name)
            .where(RiskEvent.user_id == user.id, RiskEvent.created_at >= since_24h)
            .order_by(desc(RiskEvent.id))
            .limit(4)
        ).scalars().all()
        reason_list = list(dict.fromkeys([rule["name"], *[r for r in prev_reasons if r]]))[:3]
        detailed_reason = f"您的账号因触发系统安全合规策略已被限制登录，涉及原因包括但不限于：{'、'.join(reason_list)}。"
        profile.status = "disabled"
        profile.ban_reason = detailed_reason[:250]
        profile.banned_at = datetime.utcnow()
        user.status = "disabled"
        if device_fp:
            _record_banned_fingerprint(
                db, fp_type="device", fp_value=device_fp, user=user, reason=detailed_reason
            )
        if client_ip:
            _record_banned_fingerprint(
                db, fp_type="ip", fp_value=client_ip, user=user, reason=detailed_reason
            )

    ev = RiskEvent(
        user_id=user.id,
        username=user.username,
        rule_code=rule_code,
        rule_name=rule["name"],
        severity=rule["severity"],
        score_delta=delta,
        score_after=new_score,
        action_taken=action_taken,
        client_ip=client_ip[:64],
        device_fp=device_fp[:128],
        ip_region=ip_region[:64],
        isp=isp[:64],
        user_agent=user_agent[:250],
        detail_json=detail or {},
    )
    db.add(ev)
    db.commit()
    db.refresh(profile)
    db.refresh(ev)

    write_audit_log(
        db,
        action="risk_ban" if should_ban else "risk_deduct",
        resource_type="user_risk_profile",
        resource_id=str(user.id),
        result="blocked" if should_ban else "warning",
        detail={
            "rule_code": rule_code,
            "rule_name": rule["name"],
            "score_delta": delta,
            "score_after": new_score,
            "client_ip": client_ip,
            "device_fp": device_fp,
        },
        username=user.username,
        request=request,
    )
    return profile, ev, should_ban


def evaluate_login_risk(
    db: Session,
    *,
    user: SysUser,
    request: Request,
    risk_context: dict[str, Any] | None = None,
) -> UserRiskProfile:
    """
    登录认证通过后的严格风控审查：
    1. 若账号已封禁：补充记录设备/IP黑名单，并抛出 403 -> "Your orgnazition has been disabled."
    2. 检查是否使用过被封禁账号的电脑（device_fp）或 IP -> 连带扣分
    3. 检查海外 IP、异地登录、非移动网络、疑似爬虫、疑似 AI 助手、鼠标点击器 -> 扣分/封号
    """
    ctx = risk_context or {}
    client_ip = get_client_ip(request, ctx)
    device_fp = get_device_fp(request, ctx)
    ua = (request.headers.get("User-Agent") or "").strip()
    ua_lower = ua.lower()

    geo_country = str(
        ctx.get("geo_country") or request.headers.get("X-Geo-Country") or "CN"
    ).strip().upper()
    geo_region = str(
        ctx.get("geo_region") or request.headers.get("X-Geo-Region") or "默认属地"
    ).strip()
    isp = str(
        ctx.get("network_isp") or request.headers.get("X-Network-ISP") or ""
    ).strip()

    profile = get_or_create_risk_profile(db, user)

    # 1) 已被封禁的账号：认证后直接返回固定英文封禁提示（仅当账号确实被禁用且封号机制开启或被管理员手动停用时拦截）
    if user.status != "active" or (bool(_RISK_SETTINGS["auto_ban_enabled"]) and profile.status == "disabled"):
        if device_fp:
            _record_banned_fingerprint(
                db,
                fp_type="device",
                fp_value=device_fp,
                user=user,
                reason=profile.ban_reason or "已封禁账号尝试登录",
            )
        if client_ip:
            _record_banned_fingerprint(
                db,
                fp_type="ip",
                fp_value=client_ip,
                user=user,
                reason=profile.ban_reason or "已封禁账号尝试登录",
            )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=build_ban_detail_message(db, profile),
        )

    triggered_rules: list[tuple[str, dict[str, Any]]] = []

    # 2) 关联封禁设备 / 封禁 IP 跨账号连带扣分
    if device_fp:
        banned_dev = db.execute(
            select(BannedFingerprint).where(
                BannedFingerprint.fp_type == "device",
                BannedFingerprint.fp_value == device_fp,
                BannedFingerprint.is_active == True,  # noqa: E712
            )
        ).scalar_one_or_none()
        if banned_dev and banned_dev.source_user_id != user.id:
            triggered_rules.append(
                (
                    "banned_device_assoc",
                    {
                        "linked_banned_user": banned_dev.source_username,
                        "device_fp": device_fp,
                    },
                )
            )

    if client_ip:
        banned_ip = db.execute(
            select(BannedFingerprint).where(
                BannedFingerprint.fp_type == "ip",
                BannedFingerprint.fp_value == client_ip,
                BannedFingerprint.is_active == True,  # noqa: E712
            )
        ).scalar_one_or_none()
        if banned_ip and banned_ip.source_user_id != user.id:
            triggered_rules.append(
                (
                    "banned_ip_assoc",
                    {
                        "linked_banned_user": banned_ip.source_username,
                        "client_ip": client_ip,
                    },
                )
            )

    # 3) 海外 IP 登录检测
    if geo_country and geo_country not in ("CN", "CHINA", "中国"):
        triggered_rules.append(
            ("overseas_ip", {"geo_country": geo_country, "client_ip": client_ip})
        )

    # 4) 异地登录检测（与历史常用属地不一致）
    baseline_region = profile.last_login_region or "默认属地"
    if geo_region and baseline_region != "默认属地" and geo_region != baseline_region:
        triggered_rules.append(
            (
                "remote_login",
                {"baseline_region": baseline_region, "current_region": geo_region},
            )
        )

    # 5) 非移动网络登录检测（仅当明确上报了非运营商网络标识时触发，避免公网 HTTPS 正常访问无 ISP 头时误判）
    is_private = _is_private_or_loopback_ip(client_ip)
    if isp:
        if not any(k in isp.upper() for k in ("移动", "CMCC", "CHINA MOBILE", "内网", "LOCAL")):
            triggered_rules.append(
                ("non_cmcc_network", {"isp": isp, "client_ip": client_ip})
            )

    # 6) 疑似爬虫检测（UA 特征 + 短时高频请求）
    now_ts = time.time()
    bucket = _REQUEST_TIMESTAMPS[f"ip:{client_ip}"]
    bucket.append(now_ts)
    recent_10s = sum(1 for t in bucket if now_ts - t <= 10.0)
    matched_crawler = next((sig for sig in CRAWLER_UA_SIGNATURES if sig in ua_lower), None)
    if (matched_crawler and client_ip != "testclient") or recent_10s > 60 or bool(ctx.get("suspected_crawler")):
        triggered_rules.append(
            (
                "suspected_crawler",
                {"matched_ua": matched_crawler, "recent_10s_requests": recent_10s},
            )
        )

    # 7) 疑似 AI 助手检测（webdriver / headless / AI Agent UA / 上报标记）
    matched_ai = next((sig for sig in AI_ASSISTANT_SIGNATURES if sig in ua_lower), None)
    if (
        matched_ai
        or bool(ctx.get("webdriver"))
        or bool(ctx.get("headless"))
        or bool(ctx.get("suspected_ai_assistant"))
    ):
        triggered_rules.append(
            (
                "suspected_ai_assistant",
                {
                    "matched_ua": matched_ai,
                    "webdriver": bool(ctx.get("webdriver")),
                    "headless": bool(ctx.get("headless")),
                },
            )
        )

    # 8) 鼠标点击器操作检测
    if bool(ctx.get("auto_clicker")) or bool(ctx.get("click_anomaly")):
        triggered_rules.append(
            (
                "auto_clicker",
                {"click_stats": ctx.get("click_stats") or "固定间隔高频连点"},
            )
        )

    banned_now = False
    for rule_code, detail in triggered_rules:
        profile, _, did_ban = apply_risk_violation(
            db,
            user=user,
            rule_code=rule_code,
            client_ip=client_ip,
            device_fp=device_fp,
            ip_region=geo_region,
            isp=isp or ("内网/移动办公网" if is_private else "公网"),
            user_agent=ua,
            detail=detail,
            request=request,
        )
        if did_ban:
            banned_now = True

    if banned_now:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=build_ban_detail_message(db, profile),
        )

    # 正常登录：更新设备与 IP 画像
    profile.last_login_ip = client_ip
    profile.last_login_region = geo_region
    profile.last_login_isp = isp or ("运营商内网" if is_private else "运营商网络")
    if device_fp:
        profile.last_device_fp = device_fp
    known_ips = list(profile.known_ips_json or [])
    if client_ip and client_ip not in known_ips:
        known_ips.append(client_ip)
        profile.known_ips_json = known_ips[-10:]
    known_devs = list(profile.known_devices_json or [])
    if device_fp and device_fp not in known_devs:
        known_devs.append(device_fp)
        profile.known_devices_json = known_devs[-10:]
    db.commit()
    return profile


def unban_user_risk_profile(
    db: Session,
    *,
    user: SysUser,
    clear_fingerprints: bool = True,
    operator_username: str = "admin",
) -> UserRiskProfile:
    """管理员解封账号并恢复风控分至 100"""
    profile = get_or_create_risk_profile(db, user)
    profile.risk_score = 100
    profile.status = "active"
    profile.ban_reason = ""
    profile.banned_at = None
    user.status = "active"

    if clear_fingerprints:
        fps = db.execute(
            select(BannedFingerprint).where(BannedFingerprint.source_user_id == user.id)
        ).scalars().all()
        for fp in fps:
            fp.is_active = False

    db.commit()
    db.refresh(profile)

    write_audit_log(
        db,
        action="risk_unban",
        resource_type="user_risk_profile",
        resource_id=str(user.id),
        result="success",
        detail={"unbanned_user": user.username, "clear_fingerprints": clear_fingerprints},
        username=operator_username,
    )
    return profile


def list_risk_overview(db: Session) -> dict[str, Any]:
    users = db.execute(select(SysUser).order_by(SysUser.id)).scalars().all()
    profiles_map = {
        p.user_id: p
        for p in db.execute(select(UserRiskProfile)).scalars().all()
    }
    user_items: list[dict[str, Any]] = []
    for u in users:
        p = profiles_map.get(u.id)
        score = p.risk_score if p else (0 if u.status == "disabled" else 100)
        st = p.status if p else u.status
        user_items.append(
            {
                "user_id": u.id,
                "username": u.username,
                "display_name": u.display_name,
                "risk_score": score,
                "status": st,
                "ban_reason": p.ban_reason if p else "",
                "banned_at": p.banned_at.isoformat() if p and p.banned_at else None,
                "last_login_ip": p.last_login_ip if p else "",
                "last_login_region": p.last_login_region if p else "",
                "last_login_isp": p.last_login_isp if p else "",
                "last_device_fp": p.last_device_fp if p else "",
            }
        )

    # 低分与已封禁账号排前，方便管理员一眼排查
    user_items.sort(key=lambda x: (0 if x["status"] == "disabled" else 1, x["risk_score"], x["user_id"]))

    events = db.execute(
        select(RiskEvent).order_by(desc(RiskEvent.id)).limit(50)
    ).scalars().all()
    banned_fps = db.execute(
        select(BannedFingerprint)
        .where(BannedFingerprint.is_active == True)  # noqa: E712
        .order_by(desc(BannedFingerprint.id))
        .limit(50)
    ).scalars().all()

    return {
        "summary": {
            "total_users": len(user_items),
            "banned_users": sum(1 for u in user_items if u["status"] == "disabled"),
            "warning_users": sum(
                1 for u in user_items if u["status"] == "active" and u["risk_score"] < 100
            ),
            "active_banned_fingerprints": len(banned_fps),
            "recent_events_count": len(events),
            "ban_threshold": BAN_SCORE_THRESHOLD,
            "auto_ban_enabled": bool(_RISK_SETTINGS["auto_ban_enabled"]),
        },
        "rules": [
            {"code": k, **v} for k, v in RISK_RULES.items()
        ],
        "profiles": user_items[:60],
        "banned_fingerprints": [
            {
                "id": fp.id,
                "fp_type": fp.fp_type,
                "fp_value": fp.fp_value,
                "source_user_id": fp.source_user_id,
                "source_username": fp.source_username,
                "reason": fp.reason,
                "created_at": fp.created_at.isoformat() if fp.created_at else None,
            }
            for fp in banned_fps
        ],
        "events": [
            {
                "id": ev.id,
                "user_id": ev.user_id,
                "username": ev.username,
                "rule_code": ev.rule_code,
                "rule_name": ev.rule_name,
                "severity": ev.severity,
                "score_delta": ev.score_delta,
                "score_after": ev.score_after,
                "action_taken": ev.action_taken,
                "client_ip": ev.client_ip,
                "device_fp": ev.device_fp,
                "ip_region": ev.ip_region,
                "isp": ev.isp,
                "detail": ev.detail_json or {},
                "created_at": ev.created_at.isoformat() if ev.created_at else None,
            }
            for ev in events
        ],
    }
