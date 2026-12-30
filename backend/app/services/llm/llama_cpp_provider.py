import json
from datetime import datetime
from typing import Any

import httpx

from app.services.llm.base import BaseLLMProvider, LLMGenerationMeta


class LlamaCppOpenAIProvider(BaseLLMProvider):
    """
    面向开源本地推理框架（如 llama.cpp 的 llama-server、vLLM、Ollama）的
    OpenAI 兼容接口适配器。
    """

    def __init__(
        self,
        base_url: str,
        model_name: str,
        api_key: str = "not-required",
        temperature: float = 0.2,
        timeout_seconds: int = 60,
    ) -> None:
        self.provider_name = "llama_cpp"
        self.base_url = base_url.rstrip("/")
        self.model_version = model_name
        self.api_key = api_key
        self.temperature = temperature
        self.timeout_seconds = timeout_seconds

    async def generate_structured(
        self,
        task_type: str,
        system_prompt: str,
        user_payload: dict[str, Any],
    ) -> tuple[dict[str, Any], LLMGenerationMeta]:
        endpoint = f"{self.base_url}/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        payload = {
            "model": self.model_version,
            "temperature": self.temperature,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": json.dumps(
                        {"task_type": task_type, "input": user_payload},
                        ensure_ascii=False,
                    ),
                },
            ],
        }

        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            resp = await client.post(endpoint, headers=headers, json=payload)
            resp.raise_for_status()
            body = resp.json()

        raw_content = body["choices"][0]["message"]["content"]
        parsed = json.loads(raw_content)

        meta = LLMGenerationMeta(
            provider=self.provider_name,
            model_version=self.model_version,
            generated_at=datetime.utcnow(),
            is_ai_draft=True,
            draft_notice="AI 辅助生成草稿，需人工审核",
        )
        return parsed, meta
