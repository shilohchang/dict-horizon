from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import SensitiveWord


def scan_sensitive_text(db: Session, text: str) -> dict[str, Any]:
    words = db.execute(
        select(SensitiveWord).where(SensitiveWord.is_enabled == True)  # noqa: E712
    ).scalars().all()

    matches: list[dict[str, Any]] = []
    has_block = False

    for item in words:
        if item.word and item.word in text:
            if item.severity == "block":
                has_block = True
            matches.append(
                {
                    "id": item.id,
                    "word": item.word,
                    "category": item.category,
                    "severity": item.severity,
                    "replacement_hint": item.replacement_hint,
                }
            )

    return {
        "passed": not has_block,
        "blocked": has_block,
        "match_count": len(matches),
        "matches": matches,
        "compliance_notice": (
            "检测通过，无阻断级敏感词（导出前仍须人工复核）"
            if not has_block
            else "命中阻断级合规敏感词，禁止提交或导出，请按建议修改"
        ),
    }
