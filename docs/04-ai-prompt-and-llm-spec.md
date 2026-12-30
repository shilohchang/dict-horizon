# AI 提示词、结构化输出与大模型适配层规范

## 1. 大模型适配层设计（Demo → llama.cpp 平滑切换）

后端通过 `backend/app/services/llm/` 提供统一的 `BaseLLMProvider` 接口，业务层不耦合具体模型实现：

- **当前默认（`LLM_PROVIDER=demo`）**：`DemoMockProvider`
  - 完全离线运行，无需 GPU 或外部 API Key；
  - 基于输入商机、规则权重和知识库条目生成确定性、结构化的研判报告、方案草稿和报批草稿，且完整填充 `source_citations`、`model_version`、`confidence` 等字段，用于功能演示、联调与自动化测试。
- **后期开源部署（`LLM_PROVIDER=llama_cpp`）**：`LlamaCppOpenAIProvider`
  - 对接本地 `llama.cpp` 启动的 `llama-server`（OpenAI 兼容 `/v1/chat/completions` 接口）；
  - 通过环境变量 `LLM_BASE_URL`（如 `http://127.0.0.1:8080/v1`）、`LLM_MODEL_NAME`、`LLM_TEMPERATURE`、`LLM_TIMEOUT_SECONDS` 一键切换，无需改动业务代码。
  - 同时兼容 vLLM / Ollama / 其他 OpenAI 协议私有化模型网关。

---

## 2. 核心 AI 场景与结构化输出契约

### 2.1 商机实体抽取 (`opportunity_extract`)
- **输入**：`raw_document` 原文正文、标题、来源类型、原文 URL、发布时间。
- **输出 JSON**：
  ```json
  {
    "is_dict_opportunity": true,
    "title": "示例数字化平台建设项目线索",
    "customer_name": "某政务数据管理机构",
    "region": "示例区域",
    "industry": "数字政府",
    "budget_clue": "预计预算 1200 万元（来自年度采购意向）",
    "time_window": "预计 2027 年 Q1 招标",
    "tags": ["数字化", "DICT"],
    "confidence": 0.86,
    "source_citations": [
      {"doc_id": 101, "quote": "拟于明年一季度开展数字化平台采购，预算1200万元", "url": "https://..."}
    ]
  }
  ```

### 2.2 可参与研判 (`opportunity_assess`)
- **输入**：商机字段、关联政策动态、配置好的 8 维度权重、匹配的历史案例与能力条目。
- **输出 JSON**：
  ```json
  {
    "recommendation": "recommend",
    "total_score": 82.5,
    "dimension_scores": [
      {"key": "customer_match", "label": "客户匹配度", "weight": 0.15, "score": 88, "reason": "..."}
    ],
    "summary": "综合研判建议参与...",
    "risks": ["项目要求具备涉密信息系统集成甲级资质，需核实联合体方案"],
    "missing_info": ["具体评分细则及运维服务年限尚未披露"],
    "confidence": 0.84,
    "source_citations": []
  }
  ```
  > `recommendation` 枚举：`recommend`（建议参与）/ `cautious`（谨慎参与）/ `not_recommend`（不建议参与）。

### 2.3 方案草稿生成 (`proposal_generate`)
- **输入**：商机详情、研判摘要、选定的方案模板章节、引用的能力库/案例库片段。
- **输出**：章节化结构数组 `sections[]`（含 `section_key`、`title`、`content_md`、`citations[]`），强制附带 `draft_notice = "AI 辅助生成草稿，需人工审核"`。

### 2.4 报批材料草稿生成 (`approval_generate`)
- **输入**：商机详情、研判结论、方案摘要、报批模板类型（`opportunity_report` 商机报备 / `project_initiation` 立项请示 / `approval_form` 审批单）。
- **输出**：模板化结构字段 + 风险提示 + 来源依据列表；**强制不含正式公文文号**，并标注草稿免责声明。

---

## 3. 防编造与可追溯约束

1. 所有提示词均采用 `System Prompt + 检索上下文 + 严格 JSON Schema` 约束，明确指示模型：**“仅依据提供的上下文作答，上下文未提及的预算、时间或资质要求必须填入 `missing_info`，严禁自行编造。”**
2. 后端对模型输出进行 Pydantic 强校验，校验失败自动重试或降级为错误状态并记录审计日志。
