from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import desc, func, select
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


PERMISSION_TREE: list[dict[str, Any]] = [
    {
        "module": "customer",
        "label": "客户管理",
        "children": [
            {"code": "customer:read", "label": "查看集团客户"},
            {"code": "customer:write", "label": "编辑客户与跟进记录"},
            {"code": "customer:contact_manage", "label": "维护 13N 联系人"},
        ],
    },
    {
        "module": "explore",
        "label": "商机探索",
        "children": [
            {"code": "radar:read", "label": "查看意向与招标公告"},
            {"code": "radar:crawl", "label": "触发公告采集与比对"},
            {"code": "signal:read", "label": "查看行业动态"},
        ],
    },
    {
        "module": "project",
        "label": "项目管理",
        "children": [
            {"code": "project:read", "label": "查看项目列表与详情"},
            {"code": "project:write", "label": "更新项目进度与中丢标"},
            {"code": "project:policy_manage", "label": "配置市公司考核口径"},
        ],
    },
    {
        "module": "materials",
        "label": "材料生成与合规查验",
        "children": [
            {"code": "proposal:write", "label": "编制方案草稿"},
            {"code": "proposal:review", "label": "复核方案草稿"},
            {"code": "approval:write", "label": "编制报批材料"},
            {"code": "approval:approve", "label": "审批报批材料"},
            {"code": "risk:manage", "label": "项目可参与研判与风控"},
        ],
    },
    {
        "module": "analytics",
        "label": "数据分析",
        "children": [
            {"code": "reports:read_all", "label": "查看全局经营分析"},
            {"code": "reports:read_scoped", "label": "查看管辖范围经营分析"},
        ],
    },
    {
        "module": "system",
        "label": "系统管理",
        "children": [
            {"code": "admin:users_read", "label": "查看用户与角色"},
            {"code": "admin:users", "label": "管理用户与激活码"},
            {"code": "admin:orgs", "label": "管理部门组织树"},
            {"code": "admin:roles", "label": "管理角色与权限"},
            {"code": "admin:plugins", "label": "管理采集与扩展插件"},
            {"code": "admin:audit_read", "label": "查看审计日志与风控中心"},
            {"code": "source:read", "label": "查看数据源与 MCP"},
            {"code": "source:write", "label": "配置数据源与 MCP"},
        ],
    },
]


@router.get("/permission-tree", response_model=ApiResponse[list[dict[str, Any]]])
async def get_permission_tree(
    request: Request,
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    return ApiResponse(data=PERMISSION_TREE, request_id=getattr(request.state, "request_id", ""))


@router.get("/roles", response_model=ApiResponse[list[dict[str, Any]]])
async def list_roles(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    roles = db.execute(select(SysRole).order_by(SysRole.id)).scalars().all()
    counts = dict(
        db.execute(
            select(SysUserRole.role_id, func.count(SysUserRole.id)).group_by(SysUserRole.role_id)
        ).all()
    )
    data = [
        {
            "id": r.id,
            "role_code": r.role_code,
            "role_name": r.role_name,
            "description": r.description,
            "data_scope": r.data_scope,
            "permissions": r.permissions or [],
            "user_count": int(counts.get(r.id, 0)),
        }
        for r in roles
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class CreateRoleRequest(BaseModel):
    role_code: str
    role_name: str
    description: str = ""
    data_scope: str = "own_group"
    permissions: list[str] = []


class UpdateRoleRequest(BaseModel):
    role_name: str | None = None
    description: str | None = None
    data_scope: str | None = None
    permissions: list[str] | None = None


@router.post("/roles", response_model=ApiResponse[dict[str, Any]])
async def create_role(
    payload: CreateRoleRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    code = payload.role_code.strip()
    name = payload.role_name.strip()
    if not code or not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="角色编码和名称不能为空")
    exists = db.execute(select(SysRole).where(SysRole.role_code == code)).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"角色编码 {code} 已存在")
    role = SysRole(
        role_code=code[:64],
        role_name=name[:64],
        description=payload.description.strip()[:255],
        data_scope=payload.data_scope.strip()[:32] or "own_group",
        permissions=list(dict.fromkeys([p.strip() for p in payload.permissions if p.strip()])),
    )
    db.add(role)
    db.commit()
    db.refresh(role)
    write_audit_log(
        db,
        action="role_create",
        resource_type="sys_role",
        resource_id=str(role.id),
        detail={"role_code": role.role_code, "data_scope": role.data_scope},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": role.id,
            "role_code": role.role_code,
            "role_name": role.role_name,
            "description": role.description,
            "data_scope": role.data_scope,
            "permissions": role.permissions or [],
            "user_count": 0,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.patch("/roles/{role_id}", response_model=ApiResponse[dict[str, Any]])
async def update_role(
    role_id: int,
    payload: UpdateRoleRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    role = db.get(SysRole, role_id)
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="角色不存在")
    if payload.role_name is not None and payload.role_name.strip():
        role.role_name = payload.role_name.strip()[:64]
    if payload.description is not None:
        role.description = payload.description.strip()[:255]
    if payload.data_scope is not None and payload.data_scope.strip():
        role.data_scope = payload.data_scope.strip()[:32]
    if payload.permissions is not None:
        cleaned = list(dict.fromkeys([p.strip() for p in payload.permissions if p.strip()]))
        if role.role_code == "sys_admin" and "*" not in cleaned:
            cleaned.insert(0, "*")
        role.permissions = cleaned
    db.commit()
    db.refresh(role)
    write_audit_log(
        db,
        action="role_update",
        resource_type="sys_role",
        resource_id=str(role.id),
        detail={"role_code": role.role_code, "data_scope": role.data_scope, "perm_count": len(role.permissions or [])},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": role.id,
            "role_code": role.role_code,
            "role_name": role.role_name,
            "description": role.description,
            "data_scope": role.data_scope,
            "permissions": role.permissions or [],
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.delete("/roles/{role_id}", response_model=ApiResponse[dict[str, Any]])
async def delete_role(
    role_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    role = db.get(SysRole, role_id)
    if not role:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="角色不存在")
    if role.role_code in ("sys_admin", "system_bot"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="内置核心角色不可删除")
    assigned = db.execute(
        select(func.count(SysUserRole.id)).where(SysUserRole.role_id == role_id)
    ).scalar() or 0
    if assigned > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"该角色下仍有 {assigned} 名用户，请先调整用户角色后再删除",
        )
    code = role.role_code
    db.delete(role)
    db.commit()
    write_audit_log(
        db,
        action="role_delete",
        resource_type="sys_role",
        resource_id=str(role_id),
        detail={"role_code": code},
        user=current_user,
        request=request,
    )
    return ApiResponse(data={"deleted": True, "id": role_id}, request_id=getattr(request.state, "request_id", ""))


@router.get("/orgs", response_model=ApiResponse[list[dict[str, Any]]])
async def list_orgs(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    orgs = db.execute(select(SysOrg).order_by(SysOrg.org_level, SysOrg.id)).scalars().all()
    user_counts = dict(
        db.execute(
            select(SysUser.org_id, func.count(SysUser.id))
            .where(SysUser.org_id.is_not(None))
            .group_by(SysUser.org_id)
        ).all()
    )
    data = [
        {
            "id": o.id,
            "parent_id": o.parent_id,
            "org_code": o.org_code,
            "org_name": o.org_name,
            "org_level": o.org_level,
            "region": o.region,
            "status": o.status,
            "user_count": int(user_counts.get(o.id, 0)),
        }
        for o in orgs
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class CreateOrgRequest(BaseModel):
    parent_id: int | None = None
    org_code: str
    org_name: str
    org_level: int | None = None
    region: str = ""
    status: str = "active"


class UpdateOrgRequest(BaseModel):
    parent_id: int | None = None
    org_name: str | None = None
    org_level: int | None = None
    region: str | None = None
    status: str | None = None


@router.post("/orgs", response_model=ApiResponse[dict[str, Any]])
async def create_org(
    payload: CreateOrgRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    code = payload.org_code.strip()
    name = payload.org_name.strip()
    if not code or not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="部门编码和名称不能为空")
    exists = db.execute(select(SysOrg).where(SysOrg.org_code == code)).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"部门编码 {code} 已存在")

    level = payload.org_level
    if payload.parent_id:
        parent = db.get(SysOrg, payload.parent_id)
        if not parent:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="上级部门不存在")
        if level is None:
            level = parent.org_level + 1
    elif level is None:
        level = 3

    org = SysOrg(
        parent_id=payload.parent_id,
        org_code=code[:64],
        org_name=name[:128],
        org_level=int(level),
        region=payload.region.strip()[:64],
        status="disabled" if payload.status == "disabled" else "active",
    )
    db.add(org)
    db.commit()
    db.refresh(org)
    write_audit_log(
        db,
        action="org_create",
        resource_type="sys_org",
        resource_id=str(org.id),
        detail={"org_code": org.org_code, "org_name": org.org_name, "parent_id": org.parent_id},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": org.id,
            "parent_id": org.parent_id,
            "org_code": org.org_code,
            "org_name": org.org_name,
            "org_level": org.org_level,
            "region": org.region,
            "status": org.status,
            "user_count": 0,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.patch("/orgs/{org_id}", response_model=ApiResponse[dict[str, Any]])
async def update_org(
    org_id: int,
    payload: UpdateOrgRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    org = db.get(SysOrg, org_id)
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="部门不存在")

    if payload.parent_id is not None:
        new_pid = payload.parent_id if payload.parent_id > 0 else None
        if new_pid == org_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="上级部门不能为自身")
        # 防止循环挂载到自己的子孙节点
        cursor = new_pid
        visited: set[int] = {org_id}
        while cursor:
            if cursor in visited:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="不能将部门移动到自身下级")
            visited.add(cursor)
            p_obj = db.get(SysOrg, cursor)
            cursor = p_obj.parent_id if p_obj else None
        org.parent_id = new_pid

    if payload.org_name is not None and payload.org_name.strip():
        org.org_name = payload.org_name.strip()[:128]
    if payload.org_level is not None:
        org.org_level = int(payload.org_level)
    if payload.region is not None:
        org.region = payload.region.strip()[:64]
    if payload.status in ("active", "disabled"):
        org.status = payload.status

    db.commit()
    db.refresh(org)
    write_audit_log(
        db,
        action="org_update",
        resource_type="sys_org",
        resource_id=str(org.id),
        detail={"org_name": org.org_name, "parent_id": org.parent_id, "status": org.status},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": org.id,
            "parent_id": org.parent_id,
            "org_code": org.org_code,
            "org_name": org.org_name,
            "org_level": org.org_level,
            "region": org.region,
            "status": org.status,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.delete("/orgs/{org_id}", response_model=ApiResponse[dict[str, Any]])
async def delete_org(
    org_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    org = db.get(SysOrg, org_id)
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="部门不存在")
    children_cnt = db.execute(
        select(func.count(SysOrg.id)).where(SysOrg.parent_id == org_id)
    ).scalar() or 0
    if children_cnt > 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="存在下级部门，请先删除下级部门")
    users_cnt = db.execute(
        select(func.count(SysUser.id)).where(SysUser.org_id == org_id)
    ).scalar() or 0
    if users_cnt > 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"该部门下仍有 {users_cnt} 名成员，不可删除")

    code = org.org_code
    db.delete(org)
    db.commit()
    write_audit_log(
        db,
        action="org_delete",
        resource_type="sys_org",
        resource_id=str(org_id),
        detail={"org_code": code},
        user=current_user,
        request=request,
    )
    return ApiResponse(data={"deleted": True, "id": org_id}, request_id=getattr(request.state, "request_id", ""))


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
