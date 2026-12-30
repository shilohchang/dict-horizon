from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.core.rbac import AuthUser
from app.models.entities import AuditLog


def write_audit_log(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: str = "",
    result: str = "success",
    detail: dict[str, Any] | None = None,
    user: AuthUser | None = None,
    username: str | None = None,
    role_code: str | None = None,
    request: Request | None = None,
) -> AuditLog:
    request_id = getattr(request.state, "request_id", "") if request else ""
    client_ip = request.client.host if (request and request.client) else ""

    entry = AuditLog(
        request_id=request_id,
        user_id=user.id if user else None,
        username=username or (user.username if user else "anonymous"),
        role_code=role_code or (",".join(user.role_codes) if user else ""),
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id),
        result=result,
        client_ip=client_ip,
        detail_json=detail or {},
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry
