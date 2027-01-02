from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.database import check_db_connection
from app.schemas.common import ApiResponse, HealthData, SystemMetaData
from app.services.llm.factory import get_llm_provider

router = APIRouter(tags=["System"])


@router.get("/health", response_model=ApiResponse[HealthData])
async def health_check(request: Request) -> ApiResponse[HealthData]:
    settings = get_settings()
    db_ok, db_info = check_db_connection()
    return ApiResponse(
        data=HealthData(
            status="ok" if db_ok else "degraded",
            app_name=settings.app_name,
            version=settings.app_version,
            database_connected=db_ok,
            database_info=db_info,
            llm_provider=settings.llm_provider,
            llm_model=settings.llm_model_name,
        ),
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/meta/overview", response_model=ApiResponse[SystemMetaData])
async def system_overview(request: Request) -> ApiResponse[SystemMetaData]:
    settings = get_settings()
    return ApiResponse(
        data=SystemMetaData(
            display_name_zh=settings.app_display_name,
            display_name_en=settings.app_english_name,
            full_name=settings.app_full_name,
            slogan_zh=settings.app_slogan_zh,
            slogan_en=settings.app_slogan_en,
            llm_provider=settings.llm_provider,
            llm_model=settings.llm_model_name,
            extra={
                "database_engine": "MySQL 5.7",
                "llm_switch_ready": "llama.cpp (OpenAI-compatible)",
            },
        ),
        request_id=getattr(request.state, "request_id", ""),
    )


class DemoAssessRequest(BaseModel):
    title: str = "示例 DICT 数字化建设项目"
    source_url: str = "https://example.gov.cn/public/bidding/2026-001"


@router.post("/llm/demo-preview", response_model=ApiResponse[dict[str, Any]])
async def llm_demo_preview(
    payload: DemoAssessRequest,
    request: Request,
) -> ApiResponse[dict[str, Any]]:
    provider = get_llm_provider()
    result, meta = await provider.generate_structured(
        task_type="opportunity_assess",
        system_prompt="严格依据公开信息输出可参与研判 JSON，严禁编造。",
        user_payload=payload.model_dump(),
    )
    return ApiResponse(
        data={"meta": meta.model_dump(), "result": result},
        request_id=getattr(request.state, "request_id", ""),
    )
