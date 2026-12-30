from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import (
    AuthUser,
    get_current_user,
    get_scoped_customer_ids,
    require_permissions,
)
from app.core.security import hash_password
from app.models.entities import (
    AuditLog,
    CustomerOrg,
    Opportunity,
    SysOrg,
    SysRole,
    SysUser,
    SysUserRole,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.api.v1.endpoints.focus import compute_focus_meta, is_customer_a_grade

router = APIRouter(prefix="/admin", tags=["Admin & RBAC"])


@router.get("/roles", response_model=ApiResponse[list[dict[str, Any]]])
async def list_roles(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    roles = db.execute(select(SysRole).order_by(SysRole.id)).scalars().all()
    data = [
        {
            "id": r.id,
            "role_code": r.role_code,
            "role_name": r.role_name,
            "description": r.description,
            "data_scope": r.data_scope,
            "permissions": r.permissions or [],
        }
        for r in roles
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


@router.get("/orgs", response_model=ApiResponse[list[dict[str, Any]]])
async def list_orgs(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    orgs = db.execute(select(SysOrg).order_by(SysOrg.org_level, SysOrg.id)).scalars().all()
    data = [
        {
            "id": o.id,
            "parent_id": o.parent_id,
            "org_code": o.org_code,
            "org_name": o.org_name,
            "org_level": o.org_level,
            "region": o.region,
            "status": o.status,
        }
        for o in orgs
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


@router.get("/users", response_model=ApiResponse[list[dict[str, Any]]])
async def list_users(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(require_permissions("admin:users_read")),
) -> ApiResponse[list[dict[str, Any]]]:
    users = db.execute(select(SysUser).order_by(SysUser.id)).scalars().all()
    orgs = {o.id: o.org_name for o in db.execute(select(SysOrg)).scalars().all()}
    result: list[dict[str, Any]] = []
    for u in users:
        roles = db.execute(
            select(SysRole)
            .join(SysUserRole, SysUserRole.role_id == SysRole.id)
            .where(SysUserRole.user_id == u.id)
        ).scalars().all()
        result.append(
            {
                "id": u.id,
                "username": u.username,
                "display_name": u.display_name,
                "email": u.email,
                "org_id": u.org_id,
                "org_name": orgs.get(u.org_id, "") if u.org_id else "",
                "is_system_account": u.is_system_account,
                "status": u.status,
                "role_codes": [r.role_code for r in roles],
                "role_names": [r.role_name for r in roles],
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            }
        )
    return ApiResponse(data=result, request_id=getattr(request.state, "request_id", ""))


class CreateUserRequest(BaseModel):
    username: str
    display_name: str
    password: str
    email: str = ""
    org_id: int | None = None
    role_code: str


@router.post("/users", response_model=ApiResponse[dict[str, Any]])
async def create_user(
    payload: CreateUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    exists = db.execute(
        select(SysUser).where(SysUser.username == payload.username)
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="用户名已存在")

    role = db.execute(
        select(SysRole).where(SysRole.role_code == payload.role_code)
    ).scalar_one_or_none()
    if not role:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的角色编码")

    user = SysUser(
        org_id=payload.org_id,
        username=payload.username,
        display_name=payload.display_name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        is_system_account=(payload.role_code == "system_bot"),
        status="active",
    )
    db.add(user)
    db.flush()
    db.add(SysUserRole(user_id=user.id, role_id=role.id))
    db.commit()
    db.refresh(user)

    write_audit_log(
        db,
        action="create",
        resource_type="sys_user",
        resource_id=str(user.id),
        detail={"username": user.username, "role_code": role.role_code},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": user.id, "username": user.username, "role_code": role.role_code},
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdateUserStatusRequest(BaseModel):
    status: str


@router.patch("/users/{user_id}/status", response_model=ApiResponse[dict[str, Any]])
async def update_user_status(
    user_id: int,
    payload: UpdateUserStatusRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    user = db.get(SysUser, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")
    if payload.status not in ("active", "disabled"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="状态仅支持 active/disabled")

    old_status = user.status
    user.status = payload.status
    db.commit()

    write_audit_log(
        db,
        action="update",
        resource_type="sys_user",
        resource_id=str(user.id),
        detail={"username": user.username, "old_status": old_status, "new_status": payload.status},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": user.id, "status": user.status},
        request_id=getattr(request.state, "request_id", ""),
    )


class UpdateUserRequest(BaseModel):
    display_name: str | None = None
    email: str | None = None
    org_id: int | None = None
    role_code: str | None = None
    new_password: str | None = None


@router.put("/users/{user_id}", response_model=ApiResponse[dict[str, Any]])
async def update_user(
    user_id: int,
    payload: UpdateUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    user = db.get(SysUser, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")

    if payload.display_name is not None and payload.display_name.strip():
        user.display_name = payload.display_name.strip()[:64]
    if payload.email is not None:
        user.email = payload.email.strip()[:128]
    if payload.org_id is not None:
        user.org_id = payload.org_id if payload.org_id > 0 else None
    if payload.new_password is not None and payload.new_password.strip():
        if len(payload.new_password.strip()) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="新密码长度不能少于 6 位")
        user.password_hash = hash_password(payload.new_password.strip())

    if payload.role_code:
        role = db.execute(
            select(SysRole).where(SysRole.role_code == payload.role_code)
        ).scalar_one_or_none()
        if not role:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="无效的角色编码")
        old_links = db.execute(
            select(SysUserRole).where(SysUserRole.user_id == user.id)
        ).scalars().all()
        for lk in old_links:
            db.delete(lk)
        db.flush()
        db.add(SysUserRole(user_id=user.id, role_id=role.id))
        user.is_system_account = role.role_code == "system_bot"

    db.commit()
    db.refresh(user)

    write_audit_log(
        db,
        action="update",
        resource_type="sys_user",
        resource_id=str(user.id),
        detail={
            "username": user.username,
            "display_name": user.display_name,
            "org_id": user.org_id,
            "role_code": payload.role_code,
            "password_reset": bool(payload.new_password and payload.new_password.strip()),
        },
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": user.id, "username": user.username, "display_name": user.display_name},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.delete("/users/{user_id}", response_model=ApiResponse[dict[str, Any]])
async def delete_user(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    user = db.get(SysUser, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="用户不存在")
    if user.username in ("admin", "system_bot") or user.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="不允许删除内置系统账号或当前登录账号",
        )

    uname = user.username
    links = db.execute(select(SysUserRole).where(SysUserRole.user_id == user.id)).scalars().all()
    for lk in links:
        db.delete(lk)
    db.delete(user)
    db.commit()

    write_audit_log(
        db,
        action="delete",
        resource_type="sys_user",
        resource_id=str(user_id),
        detail={"username": uname},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": user_id, "deleted": True},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/customer-groups", response_model=ApiResponse[list[dict[str, Any]]])
async def list_customer_groups(
    request: Request,
    limit: int = Query(default=24, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    scoped_ids = get_scoped_customer_ids(db, current_user)
    stmt = select(CustomerOrg).order_by(CustomerOrg.id).limit(limit)
    if scoped_ids is not None:
        if not scoped_ids:
            return ApiResponse(data=[], request_id=getattr(request.state, "request_id", ""))
        stmt = stmt.where(CustomerOrg.id.in_(scoped_ids))

    groups = db.execute(stmt).scalars().all()
    users = {u.id: u.display_name for u in db.execute(select(SysUser)).scalars().all()}
    orgs = {o.id: o.org_name for o in db.execute(select(SysOrg)).scalars().all()}

    data = [
        {
            "id": g.id,
            "group_code": g.group_code,
            "name": g.name,
            "org_type": g.org_type,
            "region": g.region,
            "industry": g.industry,
            "org_id": g.org_id,
            "org_name": orgs.get(g.org_id, "") if g.org_id else "",
            "account_manager_id": g.account_manager_id,
            "account_manager_name": users.get(g.account_manager_id, "未分配")
            if g.account_manager_id
            else "未分配",
        }
        for g in groups
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class AssignGroupRequest(BaseModel):
    account_manager_id: int | None


@router.patch("/customer-groups/{group_id}/assign", response_model=ApiResponse[dict[str, Any]])
async def assign_customer_group(
    group_id: int,
    payload: AssignGroupRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("opportunity:manage_scope")),
) -> ApiResponse[dict[str, Any]]:
    grp = db.get(CustomerOrg, group_id)
    if not grp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="集团单位不存在")

    old_am = grp.account_manager_id
    grp.account_manager_id = payload.account_manager_id
    db.commit()

    write_audit_log(
        db,
        action="update",
        resource_type="customer_org",
        resource_id=str(grp.id),
        detail={
            "group_name": grp.name,
            "old_account_manager_id": old_am,
            "new_account_manager_id": payload.account_manager_id,
        },
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": grp.id, "account_manager_id": grp.account_manager_id},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/opportunities/scoped-preview", response_model=ApiResponse[dict[str, Any]])
async def scoped_opportunities_preview(
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """
    验证 RBAC 数据隔离：
    - 客户经理仅可见自己名下集团单位的商机
    - 四级经理/解方经理可见所属组织树的商机
    - 三级经理/系统管理员可见全量商机
    """
    scoped_ids = get_scoped_customer_ids(db, current_user)
    stmt = select(Opportunity).where(Opportunity.is_deleted == False).order_by(Opportunity.id)  # noqa: E712
    if scoped_ids is not None:
        if not scoped_ids:
            return ApiResponse(
                data={"data_scope": current_user.data_scope, "total": 0, "items": []},
                request_id=getattr(request.state, "request_id", ""),
            )
        stmt = stmt.where(Opportunity.customer_id.in_(scoped_ids))

    opps = db.execute(stmt).scalars().all()
    cids = list({o.customer_id for o in opps if o.customer_id})
    cust_map = (
        {
            c.id: c
            for c in db.execute(select(CustomerOrg).where(CustomerOrg.id.in_(cids))).scalars().all()
        }
        if cids
        else {}
    )
    now = datetime.utcnow()

    items = []
    for o in opps:
        cust = cust_map.get(o.customer_id) if o.customer_id else None
        is_a = is_customer_a_grade(cust.tags, cust.industry) if cust else False
        focus_meta = compute_focus_meta(o.focus_until, is_a, now)
        items.append(
            {
                "id": o.id,
                "opportunity_code": o.opportunity_code,
                "name": o.name,
                "customer_name": o.customer_name,
                "region": o.region,
                "industry": o.industry,
                "budget_clue": o.budget_clue,
                "priority": o.priority,
                "status": o.status,
                "source_url": o.source_url,
                **focus_meta,
            }
        )
    items.sort(key=lambda x: (0 if x["is_focused"] else 1, x["id"]))
    return ApiResponse(
        data={
            "data_scope": current_user.data_scope,
            "role_names": current_user.role_names,
            "total": len(items),
            "items": items,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/audit-logs", response_model=ApiResponse[list[dict[str, Any]]])
async def list_audit_logs(
    request: Request,
    action: str | None = Query(default=None),
    username: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    _: AuthUser = Depends(require_permissions("admin:audit_read")),
) -> ApiResponse[list[dict[str, Any]]]:
    stmt = select(AuditLog).order_by(desc(AuditLog.id)).limit(limit)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if username:
        stmt = stmt.where(AuditLog.username == username)

    logs = db.execute(stmt).scalars().all()
    data = [
        {
            "id": row.id,
            "request_id": row.request_id,
            "username": row.username,
            "role_code": row.role_code,
            "action": row.action,
            "resource_type": row.resource_type,
            "resource_id": row.resource_id,
            "result": row.result,
            "client_ip": row.client_ip,
            "detail": row.detail_json or {},
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in logs
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))
