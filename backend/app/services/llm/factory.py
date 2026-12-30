from app.core.config import get_settings
from app.services.llm.base import BaseLLMProvider
from app.services.llm.demo_provider import DemoMockProvider
from app.services.llm.llama_cpp_provider import LlamaCppOpenAIProvider


def get_llm_provider() -> BaseLLMProvider:
    settings = get_settings()
    if settings.llm_provider == "llama_cpp":
        return LlamaCppOpenAIProvider(
            base_url=settings.llm_base_url,
            model_name=settings.llm_model_name,
            api_key=settings.llm_api_key,
            temperature=settings.llm_temperature,
            timeout_seconds=settings.llm_timeout_seconds,
        )
    return DemoMockProvider(model_version=settings.llm_model_name)
