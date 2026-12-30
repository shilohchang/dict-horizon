# RBAC 权限矩阵、审计日志与合规规范（6 类角色版）

## 1. 角色定义与权限矩阵

系统内置 **6 类核心角色**，按“集团单位归属 + 三级/四级组织层级 + 系统自动化”进行细粒度权限与数据范围控制：

| 角色编码 | 角色名称 | 数据范围 (`data_scope`) | 核心职责与权限边界 |
| :--- | :--- | :--- | :--- |
| `sys_admin` | **系统管理员** | `all` | **所有权限**（`*`）：用户/组织/角色管理、集团单位绑定、数据源配置、模型切换、敏感词管理、审计日志查询、系统自动化任务触发 |
| `account_manager` | **客户经理** | `own_group` | **查看自己的集团单位商机**：仅可查看和跟进自己名下集团单位（`customer_org.account_manager_id`）的商机与关联动态，支持记录跟进 |
| `solution_manager` | **解方经理** | `org_tree` | **递交方案、写标书、项目风控、公司流程处理**：编制/递交项目方案与标书草稿、开展项目可参与研判与风控评估、起草并推进公司报批流程材料、引用知识库与案例库 |
| `level4_manager` | **四级经理** | `org_tree` | **统筹管理（四级）**：统筹查看本级及所辖客户经理/集团单位的商机、研判、方案、风控与公司流程进度，负责商机分配、复核与报表跟踪 |
| `level3_manager` | **三级经理** | `all` | **统筹管理（三级）**：跨部门/全局统筹管理，查看全量商机态势、审批领导视图、复核研判与风控结论、审批报批材料、查看审计摘要与经营看板 |
| `system_bot` | **系统** | `system` | **自动化执行账号**：定时执行「自动爬取公开信息」（`auto_crawl`）与「夜间 AI 项目审计」（`nightly_ai_audit`），全程写入系统任务记录与审计日志 |

---

## 2. 细粒度权限编码表

| 权限编码 | 说明 | 拥有角色 |
| :--- | :--- | :--- |
| `*` | 全部系统权限 | `sys_admin` |
| `opportunity:read_own_group` | 查看本人负责集团单位的商机 | `account_manager` |
| `opportunity:followup` | 记录商机跟进与推进状态 | `account_manager`, `solution_manager`, `level4_manager`, `level3_manager` |
| `opportunity:read_scope` | 统筹查看所辖范围商机 | `solution_manager`, `level4_manager`, `level3_manager` |
| `opportunity:manage_scope` | 统筹分配、调度商机 | `level4_manager`, `level3_manager` |
| `proposal:write` | 编写项目方案与标书草稿 | `solution_manager` |
| `proposal:submit` | 递交方案并进入审核流程 | `solution_manager` |
| `risk:manage` | 项目风控评估与研判编制 | `solution_manager`, `level4_manager`, `level3_manager` |
| `approval:process` | 发起与处理公司报批流程材料 | `solution_manager` |
| `approval:review` | 统筹审核报批与立项材料 | `level4_manager`, `level3_manager` |
| `dashboard:overview` | 统筹管理驾驶舱与报表看板 | `level4_manager`, `level3_manager` |
| `crawler:execute` | 自动爬取公开数据源信息 | `system_bot`, `sys_admin` |
| `ai_audit:nightly_run` | 执行夜间 AI 项目合规与风控审计 | `system_bot`, `sys_admin` |
| `admin:users` / `admin:audit` / `admin:compliance` | 用户权限、审计日志、敏感词管理 | `sys_admin`（三级经理可只读审计摘要） |

---

## 3. 全流程审计日志与夜间 AI 项目审计

1. **操作留痕**：登录、用户/角色变更、集团单位分配、敏感词检测、方案递交、流程处理、系统自动爬取、夜间 AI 审计均强制写入 `audit_log`。
2. **夜间 AI 项目审计 (`nightly_ai_audit`)**：由 `system_bot` 每日夜间自动执行（亦支持系统管理员手动触发演练），自动扫描在途商机、研判与草稿：
   - 检查是否缺失原文来源链接或采集时间；
   - 检查方案/报批草稿是否包含敏感词或违规承诺性措辞；
   - 检查超过预警天数未复核/未跟进的高优商机；
   - 生成结构化巡检报告写入 `system_task_run` 与 `audit_log`。
