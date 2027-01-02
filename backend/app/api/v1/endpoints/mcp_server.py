from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
import jwt
from pydantic import BaseModel
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, load_auth_user
from app.models.entities import (
    CustomerContact,
    CustomerOrg,
    DictProject,
    PolicySignal,
    ProjectWeeklyUpdate,
    RawDocument,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/mcp", tags=["Remote MCP Server"])

MCP_TOKEN_PREFIX = "dhp_"


def _mask_phone(phone: str | None) -> str:
    s = (phone or "").strip()
    if len(s) >= 7:
        return f"{s[:3]}****{s[-4:]}"
    return "***" if s else ""


def _create_mcp_readonly_token(user: AuthUser, valid_days: int = 30) -> tuple[str, str]:
    settings = get_settings()
    days = max(1, min(365, int(valid_days)))
    exp_dt = datetime.now(timezone.utc) + timedelta(days=days)
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "scope": "mcp_readonly",
        "exp": exp_dt,
    }
    raw_jwt = jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")
    return f"{MCP_TOKEN_PREFIX}{raw_jwt}", exp_dt.isoformat()


def _authenticate_mcp_request(request: Request, db: Session) -> AuthUser:
    auth_header = (request.headers.get("Authorization") or "").strip()
    raw_token = ""
    if auth_header.lower().startswith("bearer "):
        raw_token = auth_header[7:].strip()
    elif request.headers.get("X-MCP-Token"):
        raw_token = request.headers.get("X-MCP-Token", "").strip()

    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing MCP Bearer token",
        )

    jwt_str = raw_token[len(MCP_TOKEN_PREFIX):] if raw_token.startswith(MCP_TOKEN_PREFIX) else raw_token
    settings = get_settings()
    try:
        decoded = jwt.decode(jwt_str, settings.jwt_secret_key, algorithms=["HS256"])
        user_id = int(decoded.get("sub") or 0)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired MCP token",
        ) from exc

    user = load_auth_user(db, user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is disabled or not found",
        )
    return user


def _scoped_customer_ids(db: Session, user: AuthUser) -> list[int] | None:
    """None 表示全局可见；否则返回该角色权限范围内的客户 ID 列表"""
    if user.data_scope in ("all", "system"):
        return None
    stmt = select(CustomerOrg.id)
    if user.data_scope == "own_group":
        stmt = stmt.where(CustomerOrg.account_manager_id == user.id)
    elif user.data_scope == "org_tree" and user.org_id:
        stmt = stmt.where(CustomerOrg.org_id == user.org_id)
    else:
        stmt = stmt.where(CustomerOrg.account_manager_id == user.id)
    return list(db.execute(stmt).scalars().all())


MCP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "search_customers",
        "description": "按关键词或客户等级查询集团单位档案及脱敏后的 13N 关键联系人（自动遵循当前账号数据权限）。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "集团名称或编码关键词（可选）"},
                "limit": {"type": "integer", "description": "返回条数上限（1~30，默认 10）", "default": 10},
            },
        },
    },
    {
        "name": "list_projects",
        "description": "查询在途与历史项目列表（含商机编码、项目名称、客户名称、阶段、健康度与金额）。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "项目名、客户名或商机编码关键词（可选）"},
                "stage": {"type": "string", "description": "项目阶段过滤（可选）"},
                "limit": {"type": "integer", "description": "返回条数上限（1~30，默认 15）", "default": 15},
            },
        },
    },
    {
        "name": "get_project_detail",
        "description": "按项目 ID 获取项目详细进展周报、健康度说明与近期动态。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_id": {"type": "integer", "description": "项目 ID"},
            },
            "required": ["project_id"],
        },
    },
    {
        "name": "search_radar_notices",
        "description": "检索公开意向和招标公告，支持按关键词筛选。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "公告标题关键词（可选）"},
                "limit": {"type": "integer", "description": "返回条数上限（1~25，默认 10）", "default": 10},
            },
        },
    },
    {
        "name": "search_industry_signals",
        "description": "检索行业动态新闻、自动提取的关联集团与商机业务推荐。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "keyword": {"type": "string", "description": "新闻标题或摘要关键词（可选）"},
                "limit": {"type": "integer", "description": "返回条数上限（1~25，默认 10）", "default": 10},
            },
        },
    },
]


def _exec_tool(db: Session, user: AuthUser, name: str, args: dict[str, Any]) -> Any:
    scoped_cids = _scoped_customer_ids(db, user)

    if name == "search_customers":
        kw = str(args.get("keyword") or "").strip()
        limit = max(1, min(30, int(args.get("limit") or 10)))
        stmt = select(CustomerOrg)
        if scoped_cids is not None:
            if not scoped_cids:
                return {"total": 0, "items": []}
            stmt = stmt.where(CustomerOrg.id.in_(scoped_cids))
        if kw:
            like = f"%{kw}%"
            stmt = stmt.where(or_(CustomerOrg.name.ilike(like), CustomerOrg.group_code.ilike(like)))
        rows = db.execute(stmt.order_by(desc(CustomerOrg.id)).limit(limit)).scalars().all()
        out = []
        for c in rows:
            contacts = db.execute(
                select(CustomerContact).where(CustomerContact.customer_id == c.id).limit(8)
            ).scalars().all()
            out.append(
                {
                    "id": c.id,
                    "group_code": c.group_code,
                    "name": c.name,
                    "region": c.region,
                    "industry": c.industry,
                    "tags": c.tags or [],
                    "contacts": [
                        {
                            "tier": ct.tier,
                            "name": ct.name,
                            "title": ct.title,
                            "dept": ct.department,
                            "phone": _mask_phone(ct.phone),
                        }
                        for ct in contacts
                    ],
                }
            )
        return {"total": len(out), "items": out}

    if name == "list_projects":
        kw = str(args.get("keyword") or "").strip()
        stage = str(args.get("stage") or "").strip()
        limit = max(1, min(30, int(args.get("limit") or 15)))
        stmt = select(DictProject)
        if scoped_cids is not None:
            if not scoped_cids:
                return {"total": 0, "items": []}
            stmt = stmt.where(DictProject.customer_id.in_(scoped_cids))
        if kw:
            like = f"%{kw}%"
            stmt = stmt.where(
                or_(
                    DictProject.name.ilike(like),
                    DictProject.customer_name.ilike(like),
                    DictProject.project_code.ilike(like),
                )
            )
        if stage:
            stmt = stmt.where(DictProject.stage == stage)
        rows = db.execute(stmt.order_by(desc(DictProject.updated_at)).limit(limit)).scalars().all()
        return {
            "total": len(rows),
            "items": [
                {
                    "id": p.id,
                    "project_code": p.project_code,
                    "name": p.name,
                    "customer_name": p.customer_name,
                    "stage": p.stage,
                    "health_status": p.health_status,
                    "bid_outcome": p.bid_outcome,
                    "amount_wan": float(p.amount_wan or 0),
                    "owner_name": p.owner_name,
                    "last_followup_at": p.last_followup_at.isoformat() if p.last_followup_at else None,
                }
                for p in rows
            ],
        }

    if name == "get_project_detail":
        pid = int(args.get("project_id") or 0)
        proj = db.get(DictProject, pid)
        if not proj:
            return {"error": "Project not found"}
        if scoped_cids is not None and proj.customer_id not in scoped_cids:
            return {"error": "Permission denied for this project"}
        updates = db.execute(
            select(ProjectWeeklyUpdate)
            .where(ProjectWeeklyUpdate.project_id == proj.id)
            .order_by(desc(ProjectWeeklyUpdate.id))
            .limit(8)
        ).scalars().all()
        return {
            "id": proj.id,
            "project_code": proj.project_code,
            "name": proj.name,
            "customer_name": proj.customer_name,
            "stage": proj.stage,
            "health_status": proj.health_status,
            "health_reason": proj.health_reason,
            "amount_wan": float(proj.amount_wan or 0),
            "weekly_updates": [
                {
                    "week": u.week_label,
                    "summary": u.progress_summary,
                    "next_plan": u.next_week_plan,
                    "risks": u.risks_or_blockers,
                    "author": u.author_name,
                }
                for u in updates
            ],
        }

    if name == "search_radar_notices":
        kw = str(args.get("keyword") or "").strip()
        limit = max(1, min(25, int(args.get("limit") or 10)))
        stmt = select(RawDocument).where(RawDocument.source_type == "bidding")
        if kw:
            stmt = stmt.where(RawDocument.title.ilike(f"%{kw}%"))
        rows = db.execute(stmt.order_by(desc(RawDocument.id)).limit(limit)).scalars().all()
        return {
            "total": len(rows),
            "items": [
                {
                    "id": d.id,
                    "title": d.title,
                    "region": d.region,
                    "industry": d.industry,
                    "published_at": d.published_at.isoformat() if d.published_at else None,
                    "url": d.source_url,
                }
                for d in rows
            ],
        }

    if name == "search_industry_signals":
        kw = str(args.get("keyword") or "").strip()
        limit = max(1, min(25, int(args.get("limit") or 10)))
        stmt = select(PolicySignal)
        if kw:
            like = f"%{kw}%"
            stmt = stmt.where(or_(PolicySignal.title.ilike(like), PolicySignal.summary.ilike(like)))
        rows = db.execute(stmt.order_by(desc(PolicySignal.id)).limit(limit)).scalars().all()
        return {
            "total": len(rows),
            "items": [
                {
                    "id": s.id,
                    "title": s.title,
                    "summary": s.summary,
                    "region": s.region,
                    "industry": s.industry,
                    "alert_level": s.alert_level,
                    "tags": s.tags or [],
                }
                for s in rows
            ],
        }

    raise KeyError(f"Unknown tool: {name}")


class CreateMcpTokenRequest(BaseModel):
    valid_days: int = 30


@router.post("/token", response_model=ApiResponse[dict[str, Any]])
async def issue_mcp_token(
    payload: CreateMcpTokenRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """为当前登录用户签发只读远程 MCP 访问令牌（继承本人 RBAC 数据权限）"""
    token, expires_at = _create_mcp_readonly_token(current_user, valid_days=payload.valid_days)
    write_audit_log(
        db,
        action="mcp_token_issue",
        resource_type="mcp_server",
        resource_id=current_user.username,
        detail={"valid_days": payload.valid_days, "data_scope": current_user.data_scope},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "token": token,
            "expires_at": expires_at,
            "scope": "mcp_readonly",
            "data_scope": current_user.data_scope,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("")
async def mcp_jsonrpc_endpoint(
    request: Request,
    db: Session = Depends(get_db),
) -> Response:
    """
    标准远程 MCP Server 端点（Streamable HTTP / JSON-RPC 2.0）：
    支持 WorkBuddy、Cursor、Claude Desktop 等客户端直接通过 URL + Bearer Token 接入只读数据。
    """
    user = _authenticate_mcp_request(request, db)
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        return Response(
            content=json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}),
            media_type="application/json",
            status_code=400,
        )

    req_id = body.get("id")
    method = str(body.get("method") or "")
    params = body.get("params") or {}

    if method == "notifications/initialized":
        return Response(status_code=202)

    if method == "initialize":
        res = {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "horizon-mcp", "version": "1.0.0"},
            },
        }
        return Response(content=json.dumps(res, ensure_ascii=False), media_type="application/json")

    if method == "ping":
        return Response(
            content=json.dumps({"jsonrpc": "2.0", "id": req_id, "result": {}}),
            media_type="application/json",
        )

    if method == "tools/list":
        res = {"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}}
        return Response(content=json.dumps(res, ensure_ascii=False), media_type="application/json")

    if method == "tools/call":
        tool_name = str(params.get("name") or "")
        tool_args = params.get("arguments") or {}
        try:
            data = _exec_tool(db, user, tool_name, tool_args)
            write_audit_log(
                db,
                action="mcp_tool_call",
                resource_type="mcp_server",
                resource_id=tool_name,
                detail={"args": tool_args, "data_scope": user.data_scope},
                user=user,
                request=request,
            )
            res = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=2)}
                    ]
                },
            }
        except KeyError as exc:
            res = {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": str(exc)},
            }
        except Exception as exc:  # noqa: BLE001
            res = {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": f"Tool execution error: {exc}"},
            }
        return Response(content=json.dumps(res, ensure_ascii=False), media_type="application/json")

    return Response(
        content=json.dumps(
            {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}
        ),
        media_type="application/json",
    )
