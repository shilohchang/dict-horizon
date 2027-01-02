from abc import ABC, abstractmethod
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class Citation(BaseModel):
    doc_id: int | None = None
    title: str
    url: str
    quote: str
    collected_at: str | None = None


class LLMGenerationMeta(BaseModel):
    provider: str
    model_version: str
    generated_at: datetime = Field(default_factory=datetime.utcnow)
    is_ai_draft: bool = True
    draft_notice: str = "AI 辅助生成草稿，需人工审核"


class BaseLLMProvider(ABC):
    provider_name: str
    model_version: str

    @abstractmethod
    async def generate_structured(
        self,
        task_type: str,
        system_prompt: str,
        user_payload: dict[str, Any],
    ) -> tuple[dict[str, Any], LLMGenerationMeta]:
        """执行结构化生成，返回 (结构化内容, 生成元数据)"""
        raise NotImplementedError
