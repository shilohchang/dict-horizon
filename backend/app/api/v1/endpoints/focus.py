import math
from datetime import datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, get_scoped_customer_ids
from app.models.entities import CustomerOrg, DictProject, Opportunity
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/focus", tags=["Focus Follow-up"])


def extract_customer_grade(tags: list[str] | None, industry: str | None) -> str:
    for t in tags or []:
        if isinstance(t, str) and t.startswith("等级:"):
            return t.split(":", 1)[1].strip().upper()
    if industry and "级集团" in industry:
        return industry.replace("级集团", "").strip().upper()
    return ""


def is_customer_a_grade(tags: list[str] | None, industry: str | None) -> bool:
    return extract_customer_grade(tags, industry).startswith("A")


def compute_focus_meta(
    focus_until: datetime | None,
    is_a_grade: bool,
    now: datetime | None = None,
) -> dict[str, Any]:
    now_dt = now or datetime.utcnow()
    max_focus_days = 12 if is_a_grade else 8
    if focus_until and focus_until > now_dt:
        remaining_seconds = (focus_until - now_dt).total_seconds()
        remaining_days = max(1, math.ceil(remaining_seconds / 86400))
        return {
            "is_focused": True,
            "focus_until": focus_until.isoformat(),
            "focus_remaining_days": remaining_days,
            "max_focus_days": max_focus_days,
        }
    return {
        "is_focused": False,
        "focus_until": None,
        "focus_remaining_days": 0,
        "max_focus_days": max_focus_days,
    }


class SetFocusRequest(BaseModel):
    days: int


@router.patch("/{entity_type}/{entity_id}", response_model=ApiResponse[dict[str, Any]])
async def set_focus_followup(
    entity_type: str,
    entity_id: int,
    payload: SetFocusRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """
    设置或取消客户/商机/项目的重点跟进状态：
    - days == 0：取消重点跟进
    - days in [2, 8]：普通重点跟进期限
    - A 级客户（及其关联商机/项目）支持延长至 12 天
    """
    if entity_type not in ("customer", "opportunity", "project"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="entity_type 仅支持 customer / opportunity / project",
        )

    scoped_ids = get_scoped_customer_ids(db, current_user)
    customer: CustomerOrg | None = None

    if entity_type == "customer":
        entity: Any = db.get(CustomerOrg, entity_id)
        if not entity:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="客户不存在")
        if scoped_ids is not None and entity.id not in scoped_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权操作该集团单位")
        customer = entity
    elif entity_type == "opportunity":
        entity = db.get(Opportunity, entity_id)
        if not entity or entity.is_deleted:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="商机不存在")
        if scoped_ids is not None and (entity.customer_id not in scoped_ids):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权操作该商机")
        if entity.customer_id:
            customer = db.get(CustomerOrg, entity.customer_id)
    else:
        entity = db.get(DictProject, entity_id)
        if not entity or entity.is_deleted:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="项目不存在")
        if scoped_ids is not None and (entity.customer_id not in scoped_ids):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="无权操作该项目")
        if entity.customer_id:
            customer = db.get(CustomerOrg, entity.customer_id)

    is_a = is_customer_a_grade(customer.tags, customer.industry) if customer else False
    max_days = 12 if is_a else 8
    now = datetime.utcnow()

    if payload.days == 0:
        entity.focus_until = None
        entity.focus_days = None
    else:
        if payload.days < 2 or payload.days > max_days:
            hint = "（A级客户可延长至12天）" if max_days == 8 else ""
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"重点跟进期限仅支持 2~{max_days} 天{hint}",
            )
        entity.focus_until = now + timedelta(days=payload.days)
        entity.focus_days = payload.days

    db.commit()
    db.refresh(entity)

    meta = compute_focus_meta(entity.focus_until, is_a, now)
    write_audit_log(
        db,
        action="focus_update",
        resource_type=entity_type,
        resource_id=str(entity_id),
        detail={
            "days": payload.days,
            "is_a_grade": is_a,
            "focus_until": meta["focus_until"],
        },
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "entity_type": entity_type,
            "entity_id": entity_id,
            **meta,
        },
        request_id=getattr(request.state, "request_id", ""),
    )
