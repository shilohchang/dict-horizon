# DICT 远见视界（DICT Horizon）系统总体架构设计

> **正式全称**：运营商政企 DICT 商机情报与项目决策支撑系统  
> **项目代号 / 仓库名**：`dict-horizon`  
> **品牌显示名**：DICT 远见视界 / DICT Horizon  
> **Slogan**：从公开信息到 DICT 项目决策 / From public signals to DICT project decisions

---

## 1. 技术栈选型

| 层级 | 选型 | 说明 |
| :--- | :--- | :--- |
| **前端框架** | Next.js (App Router) + React + TypeScript | 支持 SSR/CSR 混合渲染、路由清晰、便于大型政企后台模块化演进 |
| **UI 组件库** | **shadcn/ui** + Tailwind CSS + Lucide Icons | 组件源码可控、可深度定制企业级政企蓝/中性灰视觉、无黑盒依赖 |
| **后端框架** | **FastAPI** (Python 3.11+) + Pydantic v2 + SQLAlchemy 2.0 | 高性能异步框架、自动生成 OpenAPI 文档、与 Python AI/采集/文档导出生态天然契合 |
| **数据库** | **MySQL 5.7** (`InnoDB`, `utf8mb4`) | 满足运营商政企常见内网/私有化存量数据库标准，严格遵守 5.7 语法与索引约束 |
| **数据库迁移** | Alembic + 原生 `sql/init_mysql57.sql` | 同时提供初始化 SQL 与增量迁移能力，便于 DBA 审核上线 |
| **大模型适配层** | 统一 `LLMProvider` 抽象（当前：`DemoMockProvider`；后期：`LlamaCppOpenAIProvider`） | 通过 OpenAI 兼容协议无缝对接 `llama.cpp` (`llama-server`)、vLLM、Ollama 等开源本地推理框架 |
| **文档导出** | `python-docx` / `WeasyPrint` (或 `ReportLab`) / `openpyxl` | 阶段 5 落地 Word / PDF / Excel 导出，报批与方案自动带草稿水印与溯源附录 |

---

## 2. 系统逻辑架构

```mermaid
flowchart TD
    subgraph UI["前端工作台 (Next.js + shadcn/ui)"]
        W1["工作台 / 报表看板"]
        W2["商机雷达 / 动态监测"]
        W3["商机库 / 商机详情"]
        W4["研判中心 / 方案中心 / 报批中心"]
        W5["知识库与模板库 / 数据源与系统管理"]
    end

    subgraph API["后端服务层 (FastAPI)"]
        A1["认证鉴权与 RBAC 中间件"]
        A2["统一审计日志与敏感词校验"]
        A3["公开信息采集与清洗引擎"]
        A4["商机识别与规则+AI研判引擎"]
        A5["方案/报批草稿生成与导出服务"]
        A6["知识库检索与模板管理服务"]
    end

    subgraph LLM["模型适配层 (可替换)"]
        L1["Demo 演示引擎 (当前默认)"]
        L2["llama.cpp / OpenAI 兼容接口 (后期切换)"]
    end

    subgraph DATA["数据与存储层"]
        D1[("MySQL 5.7\n(核心业务 / 审计 / 知识库 / 模板)")]
        D2["本地/对象存储\n(附件 / 导出 Word & PDF)"]
    end

    UI -->|HTTPS REST JSON| API
    A4 --> LLM
    A5 --> LLM
    API --> D1
    API --> D2
```

---

## 3. 代码仓库目录结构

```text
dict-horizon/
├── docs/                           # 阶段 0 架构、数据模型、权限、AI 规范、API 文档
├── sql/                            # MySQL 5.7 建表与初始化种子 SQL
│   └── init_mysql57.sql
├── backend/                        # FastAPI 后端工程
│   ├── app/
│   │   ├── api/v1/                 # 版本化 REST 路由
│   │   ├── core/                   # 配置、数据库连接、安全、日志、合规常量
│   │   ├── models/                 # SQLAlchemy ORM 模型（兼容 MySQL 5.7）
│   │   ├── schemas/                # Pydantic 请求/响应模型
│   │   ├── services/               # 业务逻辑与 LLM 适配层（demo / llama.cpp）
│   │   └── main.py                 # FastAPI 应用入口
│   ├── pyproject.toml
│   ├── requirements.txt
│   └── .env.example
├── frontend/                       # Next.js + shadcn/ui 前端工程
│   ├── src/
│   │   ├── app/                    # App Router 页面（12 个一级模块路由）
│   │   ├── components/             # shadcn/ui 组件与业务布局组件
│   │   ├── config/                 # 品牌规范、导航菜单、状态枚举
│   │   └── lib/                    # API 客户端、工具函数
│   ├── components.json             # shadcn/ui 配置
│   └── package.json
├── docker-compose.yml              # 本地 MySQL 5.7 + 后端开发编排
└── README.md
```

---

## 4. 私有化与合规部署约束

1. **网络隔离**：支持纯内网部署，前端不依赖外部 CDN 字体/图标（生产构建可全量本地打包）；大模型默认支持内网 `llama.cpp` 推理节点。
2. **数据边界**：仅采集公开、合法、可访问网页，严格校验 `robots.txt` 与人工合规审批状态，不采集登录后数据或个人隐私数据。
3. **AI 责任边界**：所有 AI 研判与草稿输出必须包含 `is_ai_draft = true`、`source_citations`、`model_version`、`review_status`、`version_no`，且界面与导出文档强制展示“AI 辅助生成草稿，需人工审核”。
