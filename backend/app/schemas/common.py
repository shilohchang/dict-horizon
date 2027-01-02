from typing import Any, Generic, TypeVar

from pydantic import BaseModel, Field

T = TypeVar("T")


class ApiResponse(BaseModel, Generic[T]):
    code: int = 0
    message: str = "ok"
    data: T
    request_id: str = ""


class HealthData(BaseModel):
    status: str
    app_name: str
    version: str
    database_connected: bool
    database_info: str
    llm_provider: str
    llm_model: str


class SystemMetaData(BaseModel):
    repo_name: str = "dict-horizon"
    display_name_zh: str
    display_name_en: str
    full_name: str
    slogan_zh: str
    slogan_en: str
    llm_provider: str
    llm_model: str
    compliance_notice: str = Field(
        default="仅采集公开合法信息；所有 AI 研判、方案与报批材料均为辅助生成草稿，需人工审核。"
    )
    roadmap_phase: str = "Phase 0 - 蓝图设计与工程底座"
    extra: dict[str, Any] = Field(default_factory=dict)
