# 核心数据模型与 MySQL 5.7 兼容性规范

本文档定义 **DICT 远见视界（dict-horizon）** 的 13 个核心数据对象、实体关系以及 **MySQL 5.7** 专属兼容规则。

---

## 1. MySQL 5.7 严格兼容性约束

1. **字符集与排序规则**：统一使用 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`。
2. **索引键长度限制**：MySQL 5.7 默认单列索引最大 767 字节（`utf8mb4` 下每字符占 4 字节，即最多 191 字符）。因此所有建索引或 `UNIQUE` 约束的 `VARCHAR` 字段统一控制在 `VARCHAR(191)` 及以下。
3. **JSON / TEXT 字段无默认值**：MySQL 5.7 不允许为 `JSON`、`TEXT`、`LONGTEXT` 列指定 `DEFAULT` 值，应用层在写入时显式初始化（如 `[]` 或 `{}`）。
4. **时间字段规范**：统一使用 `DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP` 与 `DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`（MySQL 5.7 完全支持多列 `DATETIME` 自动时间戳，避免 2038 年问题）。
5. **查询语法限制**：禁止使用 MySQL 8.0 才引入的 `WITH (CTE)` 和窗口函数（`ROW_NUMBER()`、`OVER()`），统计与分页全部使用兼容 5.7 的标准 SQL。
6. **逻辑外键与审计留痕**：核心表保留明确的关联 ID 字段与索引，生产环境避免级联删除（采用软删除 `is_deleted` 或状态字段），确保审计可追溯。

---

## 2. 核心实体关系图（ER）

```mermaid
erDiagram
    SYS_ORG ||--o{ SYS_USER : contains
    SYS_ROLE ||--o{ SYS_USER_ROLE : assigns
    SYS_USER ||--o{ SYS_USER_ROLE : has

    DATA_SOURCE ||--o{ RAW_DOCUMENT : collects
    RAW_DOCUMENT ||--o{ POLICY_SIGNAL : extracts
    RAW_DOCUMENT ||--o{ OPPORTUNITY : generates

    CUSTOMER_ORG ||--o{ OPPORTUNITY : owns
    OPPORTUNITY ||--o{ OPPORTUNITY_FOLLOWUP : tracks
    OPPORTUNITY ||--o{ ASSESSMENT_RECORD : evaluates
    OPPORTUNITY ||--o{ PROPOSAL_DRAFT : creates
    OPPORTUNITY ||--o{ APPROVAL_DRAFT : prepares

    TEMPLATE_ITEM ||--o{ PROPOSAL_DRAFT : formats
    TEMPLATE_ITEM ||--o{ APPROVAL_DRAFT : formats
    KNOWLEDGE_ITEM ||--o{ PROPOSAL_DRAFT : cites

    SYS_USER ||--o{ AUDIT_LOG : generates
```

---

## 3. 13 个核心数据对象清单

| # | 表名 | 中文名 | 说明 |
| :--- | :--- | :--- | :--- |
| 1 | `sys_user` / `sys_role` / `sys_org` | 用户 / 角色 / 组织 | 7 类角色 RBAC、组织数据范围 |
| 2 | `data_source` | 数据源 | 政务公开、招标采购、行业动态等公开数据源配置与合规状态 |
| 3 | `raw_document` | 原始文档/公开信息 | 采集入库的原始正文、原文 URL、发布时间、采集时间、内容哈希去重 |
| 4 | `customer_org` | 客户/部门 | 政企客户、委办局、行业归属与区域信息 |
| 5 | `policy_signal` | 政策/动态 | 政务公开、发文、行业动态及预警订阅匹配结果 |
| 6 | `opportunity` | 商机 | 商机主表：预算线索、时间窗口、竞争情况、标签、最新评分、状态、负责人 |
| 7 | `assessment_record` | 研判评分 | 规则+AI 多维度评分、结论、依据、风险点、待补充信息、人工复核状态 |
| 8 | `proposal_draft` | 方案草稿 | 章节化 JSON/Markdown 内容、引用来源、能力/案例引用、版本号、审核状态 |
| 9 | `approval_draft` | 报批材料草稿 | 商机报备/立项请示/审批单结构化草稿、强制草稿标识、无正式公文号 |
| 10 | `opportunity_followup` | 任务/跟进记录 | 商机跟进日志、节点推进、附件列表 |
| 11 | `knowledge_item` | 知识库条目 | 能力库、案例库、评分规则说明、敏感词库，支持版本管理 |
| 12 | `template_item` | 模板 | 方案模板、报批模板、提示词模板、评分权重模板 |
| 13 | `audit_log` | 审计日志 | 全操作留痕（用户、角色、动作、资源、IP、请求摘要、结果、时间） |

---

## 4. 生成类对象强制公共字段规范

所有 AI 辅助生成类对象（`assessment_record`、`proposal_draft`、`approval_draft`）必须包含以下字段：

| 字段名 | MySQL 5.7 类型 | 说明 |
| :--- | :--- | :--- |
| `is_ai_draft` | `TINYINT(1) NOT NULL DEFAULT 1` | 强制标记“AI 辅助生成草稿” |
| `source_citations` | `JSON` | 来源引用数组（原文 ID、标题、URL、摘录片段、采集时间） |
| `generated_at` | `DATETIME NULL` | AI 生成时间 |
| `model_provider` | `VARCHAR(64) NOT NULL` | 模型提供方（如 `demo_mock` / `llama_cpp`） |
| `model_version` | `VARCHAR(128) NOT NULL` | 模型名称与版本（如 `demo-rule-v1` / `qwen2.5-14b-instruct-q4`） |
| `review_status` | `VARCHAR(32) NOT NULL DEFAULT 'pending_review'` | 审核状态：`pending_review` / `approved` / `rejected` / `revised` |
| `reviewed_by` | `BIGINT NULL` | 人工复核人 ID |
| `reviewed_at` | `DATETIME NULL` | 人工复核时间 |
| `version_no` | `INT NOT NULL DEFAULT 1` | 版本号（每次编辑/重生成递增） |

> 完整 MySQL 5.7 建表 DDL 见 [sql/init_mysql57.sql](file:///d:/dev/dict-horizon/sql/init_mysql57.sql)。
