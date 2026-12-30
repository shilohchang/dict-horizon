from dataclasses import dataclass
from typing import Any

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.entities import CustomerOrg, SysOrg, SysRole, SysUser, SysUserRole

bearer_scheme = HTTPBearer(auto_error=False)

ROLE_DEFINITIONS: list[dict[str, Any]] = [
    {
        "role_code": "sys_admin",
        "role_name": "系统管理员",
        "description": "拥有系统所有权限：用户、角色、组织、集团单位、数据源、模型与审计配置",
        "data_scope": "all",
        "permissions": ["*"],
    },
    {
        "role_code": "account_manager",
        "role_name": "客户经理",
        "description": "查看自己负责集团单位下的商机、关联动态并开展客户跟进",
        "data_scope": "own_group",
        "permissions": [
            "dashboard:read_own",
            "opportunity:read_own_group",
            "opportunity:followup",
            "signal:read",
        ],
    },
    {
        "role_code": "solution_manager",
        "role_name": "解方经理",
        "description": "递交方案、编写标书/方案草稿、项目风控评估与公司报批流程处理",
        "data_scope": "org_tree",
        "permissions": [
            "opportunity:read_scope",
            "opportunity:followup",
            "proposal:write",
            "proposal:submit",
            "bidding_doc:write",
            "risk:manage",
            "approval:process",
            "knowledge:read",
            "compliance:check",
        ],
    },
    {
        "role_code": "level4_manager",
        "role_name": "四级经理",
        "description": "四级机构统筹管理：统筹查看所辖商机、研判风控、方案与流程推进并分配线索",
        "data_scope": "org_tree",
        "permissions": [
            "dashboard:overview",
            "opportunity:read_scope",
            "opportunity:manage_scope",
            "opportunity:followup",
            "risk:manage",
            "proposal:review",
            "approval:review",
            "reports:read_scope",
            "signal:read",
            "admin:audit_read",
        ],
    },
    {
        "role_code": "level3_manager",
        "role_name": "三级经理",
        "description": "三级机构统筹管理：全局/本级统筹决策、研判复核、报批审批与审计监督",
        "data_scope": "all",
        "permissions": [
            "dashboard:overview",
            "opportunity:read_all",
            "opportunity:manage_all",
            "opportunity:followup",
            "risk:manage",
            "proposal:review",
            "approval:approve",
            "reports:read_all",
            "signal:read",
            "admin:users_read",
            "admin:audit_read",
        ],
    },
    {
        "role_code": "system_bot",
        "role_name": "系统",
        "description": "系统自动化执行角色：自动爬取公开信息、执行夜间 AI 项目合规与风控审计",
        "data_scope": "system",
        "permissions": [
            "crawler:execute",
            "ai_audit:nightly_run",
            "source:read",
            "audit:write_system",
        ],
    },
]


@dataclass
class AuthUser:
    id: int
    username: str
    display_name: str
    email: str
    org_id: int | None
    org_name: str
    is_system_account: bool
    role_codes: list[str]
    role_names: list[str]
    permissions: set[str]
    data_scope: str

    def has_permission(self, perm: str) -> bool:
        return "*" in self.permissions or perm in self.permissions

    def has_any_role(self, roles: set[str]) -> bool:
        return "sys_admin" in self.role_codes or bool(set(self.role_codes) & roles)


def _resolve_data_scope(scopes: list[str]) -> str:
    priority = ["all", "org_tree", "own_group", "system", "self"]
    for scope in priority:
        if scope in scopes:
            return scope
    return "self"


def load_auth_user(db: Session, user_id: int) -> AuthUser | None:
    user = db.get(SysUser, user_id)
    if not user or user.status != "active":
        return None

    role_rows = db.execute(
        select(SysRole)
        .join(SysUserRole, SysUserRole.role_id == SysRole.id)
        .where(SysUserRole.user_id == user.id)
    ).scalars().all()

    org_name = ""
    if user.org_id:
        org = db.get(SysOrg, user.org_id)
        if org:
            org_name = org.org_name

    perms: set[str] = set()
    scopes: list[str] = []
    for role in role_rows:
        scopes.append(role.data_scope)
        for p in role.permissions or []:
            perms.add(p)

    return AuthUser(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        email=user.email,
        org_id=user.org_id,
        org_name=org_name,
        is_system_account=user.is_system_account,
        role_codes=[r.role_code for r in role_rows],
        role_names=[r.role_name for r in role_rows],
        permissions=perms,
        data_scope=_resolve_data_scope(scopes),
    )


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthUser:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="未提供认证令牌，请先登录",
        )
    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="认证令牌无效或已过期",
        ) from exc

    auth_user = load_auth_user(db, user_id)
    if not auth_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="用户不存在或已停用",
        )
    request.state.auth_user = auth_user
    return auth_user


def require_permissions(*required_perms: str):
    def dependency(current_user: AuthUser = Depends(get_current_user)) -> AuthUser:
        if "*" in current_user.permissions:
            return current_user
        missing = [p for p in required_perms if p not in current_user.permissions]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"权限不足，缺少权限: {', '.join(missing)}",
            )
        return current_user

    return dependency


def get_scoped_customer_ids(db: Session, user: AuthUser) -> list[int] | None:
    """
    返回当前用户可见的集团单位 ID 列表：
    - 返回 None 表示不限（如 sys_admin / level3_manager / system_bot）
    - account_manager 严格限制为自己名下的集团单位 (CustomerOrg.account_manager_id == user.id)
    - level4_manager / solution_manager 限制为所属组织及其下级组织的集团单位
    """
    if user.data_scope in ("all", "system") or "*" in user.permissions:
        return None

    if user.data_scope == "own_group":
        rows = db.execute(
            select(CustomerOrg.id).where(CustomerOrg.account_manager_id == user.id)
        ).scalars().all()
        return list(rows)

    if user.data_scope == "org_tree" and user.org_id:
        child_org_ids = db.execute(
            select(SysOrg.id).where(SysOrg.parent_id == user.org_id)
        ).scalars().all()
        org_ids = [user.org_id, *child_org_ids]
        rows = db.execute(
            select(CustomerOrg.id).where(CustomerOrg.org_id.in_(org_ids))
        ).scalars().all()
        return list(rows)

    return []
