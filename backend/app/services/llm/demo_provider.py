from datetime import datetime
from typing import Any

from app.services.llm.base import BaseLLMProvider, LLMGenerationMeta


class DemoMockProvider(BaseLLMProvider):
    """
    演示模式大模型提供方：
    不依赖外部 API 或本地 GPU，返回严格符合合规与溯源规范的结构化演示结果，
    后期通过 LLM_PROVIDER=llama_cpp 无缝切换为本地 llama.cpp 模型服务。
    """

    def __init__(self, model_version: str = "demo-rule-v1") -> None:
        self.provider_name = "demo_mock"
        self.model_version = model_version

    async def generate_structured(
        self,
        task_type: str,
        system_prompt: str,
        user_payload: dict[str, Any],
    ) -> tuple[dict[str, Any], LLMGenerationMeta]:
        meta = LLMGenerationMeta(
            provider=self.provider_name,
            model_version=self.model_version,
            generated_at=datetime.utcnow(),
            is_ai_draft=True,
            draft_notice="AI 辅助生成草稿（演示模式），需人工审核",
        )

        title = str(user_payload.get("title") or "政企 DICT 示范商机")
        source_url = str(user_payload.get("source_url") or "https://example.gov.cn/public/notice/demo")

        if task_type == "opportunity_assess":
            result = {
                "recommendation": "recommend",
                "total_score": 82.5,
                "dimension_scores": [
                    {"key": "customer_match", "label": "客户匹配度", "weight": 0.15, "score": 88, "reason": "属于运营商政企重点服务的数字政府行业客户"},
                    {"key": "capability_match", "label": "业务能力匹配", "weight": 0.20, "score": 85, "reason": "与政企云网融合及安全运营能力高度匹配"},
                    {"key": "qualification", "label": "资质要求", "weight": 0.15, "score": 78, "reason": "常规集成与等保资质可满足，需复核专项资质条款"},
                    {"key": "budget_clue", "label": "预算/资金线索", "weight": 0.15, "score": 84, "reason": "公开采购意向已披露明确预算区间"},
                    {"key": "time_window", "label": "时间窗口", "weight": 0.10, "score": 80, "reason": "距离预计挂网仍有充足方案准备周期"},
                    {"key": "competition", "label": "竞争强度", "weight": 0.10, "score": 75, "reason": "同业竞争者预计 3 家以上，需突出本地交付优势"},
                    {"key": "compliance_risk", "label": "合规风险", "weight": 0.10, "score": 86, "reason": "信息来源为公开政务渠道，无违规线索"},
                    {"key": "case_match", "label": "历史案例匹配", "weight": 0.05, "score": 82, "reason": "同类政企 DICT 项目有可复用交付案例"},
                ],
                "summary": f"针对「{title}」，综合规则与演示引擎研判得分 82.5 分，建议参与并尽早开展客户需求澄清。",
                "risks": [
                    "具体评标办法与硬件国产化比例尚未正式发布，需持续跟踪正式招标公告。",
                    "演示模式输出仅供参考，正式立项前须由方案与合规人员人工复核。"
                ],
                "missing_info": ["正式招标文件发布时间", "运维服务期与 SLA 违约条款"],
                "confidence": 0.84,
                "source_citations": [
                    {"title": title, "url": source_url, "quote": "依据公开渠道披露的项目建设与采购意向信息"}
                ],
            }
            return result, meta

        return {
            "task_type": task_type,
            "title": f"{title}（AI 辅助生成草稿）",
            "content": "当前处于演示模式，已按标准契约返回结构化草稿占位内容，后期可无缝切换至本地 llama.cpp 模型。",
            "source_citations": [{"title": title, "url": source_url, "quote": "公开信息来源引用"}],
        }, meta
