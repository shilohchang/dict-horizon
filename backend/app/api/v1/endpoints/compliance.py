from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, require_permissions
from app.models.entities import SensitiveWord
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.services.compliance import scan_sensitive_text

router = APIRouter(prefix="/compliance", tags=["Compliance & Sensitive Words"])


@router.get("/sensitive-words", response_model=ApiResponse[list[dict[str, Any]]])
async def list_sensitive_words(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    words = db.execute(select(SensitiveWord).order_by(SensitiveWord.id)).scalars().all()
    data = [
        {
            "id": w.id,
            "word": w.word,
            "category": w.category,
            "severity": w.severity,
            "replacement_hint": w.replacement_hint,
            "is_enabled": w.is_enabled,
        }
        for w in words
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class CreateSensitiveWordRequest(BaseModel):
    word: str
    category: str = "compliance"
    severity: str = "block"
    replacement_hint: str = ""


@router.post("/sensitive-words", response_model=ApiResponse[dict[str, Any]])
async def create_sensitive_word(
    payload: CreateSensitiveWordRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:compliance")),
) -> ApiResponse[dict[str, Any]]:
    exists = db.execute(
        select(SensitiveWord).where(SensitiveWord.word == payload.word.strip())
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="该敏感词已存在")

    item = SensitiveWord(
        word=payload.word.strip(),
        category=payload.category,
        severity=payload.severity,
        replacement_hint=payload.replacement_hint,
        is_enabled=True,
        created_by=current_user.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)

    write_audit_log(
        db,
        action="create",
        resource_type="sensitive_word",
        resource_id=str(item.id),
        detail={"word": item.word, "severity": item.severity},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": item.id, "word": item.word, "severity": item.severity},
        request_id=getattr(request.state, "request_id", ""),
    )


class TextCheckRequest(BaseModel):
    text: str


@router.post("/check-text", response_model=ApiResponse[dict[str, Any]])
async def check_text_compliance(
    payload: TextCheckRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    result = scan_sensitive_text(db, payload.text)
    write_audit_log(
        db,
        action="compliance_check",
        resource_type="text_scan",
        result="success" if result["passed"] else "blocked",
        detail={"match_count": result["match_count"], "blocked": result["blocked"]},
        user=current_user,
        request=request,
    )
    return ApiResponse(data=result, request_id=getattr(request.state, "request_id", ""))
