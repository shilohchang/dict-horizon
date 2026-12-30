# DICT 远见视界（DICT Horizon）采集器插件开发规范 v1.0

> 适用对象：后端研发、数据采集开发、生态扩展开发  
> 插件目录：`backend/app/plugins/collectors/`  
> 基类源码：[base.py](file:///d:/dev/dict-horizon/backend/app/plugins/base.py) · 调度引擎：[manager.py](file:///d:/dev/dict-horizon/backend/app/plugins/manager.py) · 参考实现：[sc_ggzyjy_collector.py](file:///d:/dev/dict-horizon/backend/app/plugins/collectors/sc_ggzyjy_collector.py)

---

## 1. 设计目标与职责边界

本规范用于将所有外部公开信息源（公共资源交易网、采购意向网、政务公开网、行业资讯网等）统一封装为**独立、可热插拔的 Python 插件**，实现「放入目录 → 扫描接入 → 页面配置 → 自动调度」零主程序改动。

| 职责归属 | 具体内容 |
| :--- | :--- |
| **插件自身负责** | 1. 声明插件元信息与可配置参数（如关键词、区域、回溯天数、最大条数）<br>2. 向目标公开网站发起请求、分页拉取列表与详情页<br>3. 抽取结构化关键字段并返回标准 `CollectorRunResult` |
| **平台自动接管** | 1. 自动扫描加载、前端动态生成参数配置表单与启停开关<br>2. 按 `source_url` 的 SHA-256 哈希去重入库 `raw_document` 与 `policy_signal`<br>3. 与系统内所有商机（`opportunity`）和项目（`dict_project`）自动比对打分<br>4. 纳入每日定时调度（默认 07:30）、任务记录（`system_task_run`）与审计日志（`audit_log`）<br>5. 自动在「意向和招标公告」及「项目管理 → 详情」中展示 |

---

## 2. 目录结构与热扫描机制

### 2.1 文件放置规则
- 所有采集器插件必须放置在：`backend/app/plugins/collectors/`
- 文件命名规范：小写字母 + 下划线，以 `_collector.py` 结尾（例如：`sc_ggzyjy_collector.py`、`ccgp_intention_collector.py`）。
- 以下划线 `_` 开头的文件（如 `__init__.py`、`_helper.py`）会被扫描器自动忽略，可用于存放公共辅助函数。

### 2.2 自动发现与热加载
1. **启动自动扫描**：FastAPI 启动时在 `lifespan` 中自动扫描目录并注册所有合规插件。
2. **运行期热扫描**：新增或修改插件文件后，无需重启服务，在「**系统管理 → 插件管理**」点击「**重新扫描插件目录**」（`POST /api/v1/plugins/scan`）即可重新加载。
3. **异常隔离**：单个插件文件存在语法错误或缺少必需字段时，不会影响其他插件和主服务运行，错误信息会直接展示在「插件管理」页面顶部。

---

## 3. 核心接口与数据结构规范

每个插件文件需定义至少一个继承 `BaseCollectorPlugin` 的非抽象子类，并实现 `meta` 类属性与 `collect()` 方法。

### 3.1 元信息 `CollectorPluginMeta`

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `plugin_id` | `str` | 是 | 全局唯一插件 ID（仅限小写字母、数字、下划线，≤64 字符），如 `sc_ggzyjy_s004` |
| `name` | `str` | 是 | 中文展示名称（同步作为 `data_source.name`），如 `四川省公共资源交易信息网（绵阳 S004）` |
| `version` | `str` | 否 | 语义化版本号，默认 `"1.0.0"` |
| `author` | `str` | 否 | 作者或维护团队 |
| `description` | `str` | 否 | 插件用途、采集范围与抽取字段简述 |
| `source_type` | `str` | 否 | 枚举：`bidding`（招标/采购公告）、`gov_open`（政务公开）、`policy`（政策发文）、`news`（行业动态） |
| `base_url` | `str` | 否 | 目标站点入口 URL，用于数据源登记与合规留痕 |
| `default_region` | `str` | 否 | 默认区域（当单条记录未识别区域时回退），如 `"示例区域"` |
| `default_industry` | `str` | 否 | 默认行业（当单条记录未识别行业时回退） |
| `default_schedule` | `str` | 否 | 建议定时策略展示文本（Cron 格式），默认 `"30 7 * * *"` |
| `config_schema` | `list[PluginConfigField]` | 否 | 可配置参数声明列表，前端据此自动渲染配置表单 |

### 3.2 动态参数声明 `PluginConfigField`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `key` | `str` | 参数键名，运行时通过 `config[key]` 读取（推荐统一使用 `keyword`、`days_back`、`max_items`） |
| `label` | `str` | 前端表单展示标签（如「检索关键词」「回溯天数」） |
| `field_type` | `str` | 控件类型：`string`（文本输入框）、`number`（数字输入框）、`boolean`（复选框） |
| `default` | `Any` | 默认值（首次扫描入库时自动填充，后续支持在页面修改并持久化） |
| `description` | `str` | 输入框 placeholder 提示语 |

### 3.3 方法签名 `collect()`

```python
def collect(
    self,
    config: dict[str, Any],
    existing_url_hashes: set[str] | None = None,
) -> CollectorRunResult:
```

- `config`：已合并 `default_config`、数据库持久化配置与手动触发覆盖参数的字典；插件内部应做好类型转换与边界钳制（如 `max_items` 上限保护）。
- `existing_url_hashes`：平台传入该数据源已入库的所有 `sha256(source_url)` 集合；**强烈建议**插件在抓取详情页前判断 `url_hash in existing_url_hashes`，已存在则跳过详情页 HTTP 请求以提升速度并降低目标站点压力。
- 返回值 `CollectorRunResult(total_remote, items, errors)`：
  - `total_remote`：目标接口返回的远程命中总数；
  - `items`：`list[CollectedItem]` 标准化结果列表；
  - `errors`：单条详情抓取失败计数（单条失败不应中断整批采集）。

### 3.4 标准化结果 `CollectedItem`

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `external_id` | `str` | 是 | 目标站点原始记录 ID 或唯一标识 |
| `title` | `str` | 是 | 公告/文章标题（≤250 字符） |
| `source_url` | `str` | 是 | **原始可访问全文链接**（用于去重与合规溯源，必填） |
| `source_name` | `str` | 是 | 来源机构或频道名称 |
| `published_at` | `str` | 否 | 发布时间，格式 `YYYY-MM-DD HH:MM:SS` 或 `YYYY-MM-DD` |
| `region` | `str` | 否 | 识别出的地区（如 `示例区域`） |
| `industry` | `str` | 否 | 识别出的行业（如 `数字政府`、`智慧教育`、`智慧医疗`、`DICT信息化`） |
| `department` | `str` | 否 | 采购人/招标人/发文部门 |
| `cleaned_text` | `str` | 否 | 去除 HTML/脚本后的纯文本正文（用于商机比对与全文检索） |
| `extracted` | `dict[str, Any]` | 否 | 抽取的结构化关键字段（见下表标准键约定） |
| `raw_record` | `dict[str, Any]` | 否 | 列表接口原始 JSON 字典（便于排查与留存） |

### 3.5 `extracted` 推荐标准键约定

遵循以下键名后，前端卡片与商机比对引擎将**自动识别并高亮展示**，无需改动前端代码：

| 键名 | 类型 | 用途 |
| :--- | :--- | :--- |
| `announcement_type` | `str` | 公告类型标签（如 `招标/采购公告`、`采购意向`、`中标结果公告`、`中标候选人公示`、`更正/澄清公告`） |
| `buyer_name` | `str` | 招标人/采购人名称（**参与商机比对客户匹配**） |
| `agency_name` | `str` | 招标/采购代理机构 |
| `budget_text` | `str` | 预算/招标控制价原始文本 |
| `budget_wan` | `float \| None` | 预算/招标控制价折算值（**单位：万元**） |
| `winner_name` | `str` | 中标单位/成交供应商（命中商机时自动生成中标预警提示） |
| `win_text` | `str` | 中标金额原始文本 |
| `win_wan` | `float \| None` | 中标金额折算值（**单位：万元**） |
| `bid_open_time` | `str` | 开标时间/投标截止时间/定标时间 |
| `contact_phone` | `str` | 公告公开的业务联系电话 |
| `summary` | `str` | 结构化精简摘要（≤480 字，写入 `policy_signal.summary`） |

---

## 4. 合规与工程红线

1. **仅采集公开合法信息**：严禁采集需登录后可见的数据、内部未公开文件、个人隐私信息或明确禁止抓取的站点。
2. **严禁绕过反爬/验证码**：不得实现验证码破解、反爬绕过或伪造身份逻辑。
3. **强制来源溯源**：每条 `CollectedItem` 必须提供真实有效的 `source_url`。
4. **礼貌限流与超时控制**：
   - 单次 HTTP 请求必须设置明确超时（建议 `timeout <= 15s`）；
   - 连续访问详情页时必须加入请求间隔（建议 `time.sleep(0.12 ~ 0.5)`）；
   - 单次运行必须受 `max_items` 上限约束（建议默认 12~30 条，上限 ≤60 条）。
5. **零额外重依赖优先**：优先使用 Python 标准库（`urllib.request`、`json`、`re`、`html.parser`）或项目已安装依赖，避免引入重量级无头浏览器依赖。

---

## 5. 标准插件完整模板

将以下代码保存为 `backend/app/plugins/collectors/demo_gov_collector.py` 即可测试接入：

```python
from __future__ import annotations

import hashlib
import time
from typing import Any

from app.plugins.base import (
    BaseCollectorPlugin,
    CollectedItem,
    CollectorPluginMeta,
    CollectorRunResult,
    PluginConfigField,
)


class DemoGovCollectorPlugin(BaseCollectorPlugin):
    """示例：采购意向/政务公开采集器插件"""

    meta = CollectorPluginMeta(
        plugin_id="demo_gov_intention",
        name="政务采购意向公开采集器",
        version="1.0.0",
        author="DICT Team",
        description="按关键词采集公开采购意向公告并提取预算与采购人信息",
        source_type="bidding",
        base_url="https://example.gov.cn/intentions",
        default_region="示例区域",
        default_industry="数字政府",
        default_schedule="30 7 * * *",
        config_schema=[
            PluginConfigField(
                key="keyword",
                label="检索关键词",
                field_type="string",
                default="",
                description="如：智慧、信息化、数字化",
            ),
            PluginConfigField(
                key="days_back",
                label="回溯天数",
                field_type="number",
                default=30,
                description="采集最近 N 天公告（1~180）",
            ),
            PluginConfigField(
                key="max_items",
                label="单次最大条数",
                field_type="number",
                default=12,
                description="单次采集上限（1~60）",
            ),
        ],
    )

    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        keyword = str(config.get("keyword") or "").strip()
        max_items = max(1, min(60, int(config.get("max_items") or 12)))
        seen = existing_url_hashes or set()

        items: list[CollectedItem] = []
        errors = 0

        # 1. 拉取公开列表接口（此处替换为实际 HTTP 请求）
        raw_list: list[dict[str, Any]] = []

        for rec in raw_list[:max_items]:
            url = str(rec.get("url") or "").strip()
            if not url:
                continue
            url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()

            # 2. 增量跳过已入库的详情页抓取
            cleaned_text = str(rec.get("snippet") or "")
            if url_hash not in seen:
                try:
                    # TODO: 请求详情页并提取正文
                    time.sleep(0.15)
                except Exception:
                    errors += 1

            items.append(
                CollectedItem(
                    external_id=str(rec.get("id") or url_hash[:16]),
                    title=str(rec.get("title") or "未命名公告"),
                    source_url=url,
                    source_name=self.meta.name,
                    published_at=str(rec.get("published_at") or ""),
                    region=str(rec.get("region") or self.meta.default_region),
                    industry=self.meta.default_industry,
                    department=str(rec.get("buyer") or ""),
                    cleaned_text=cleaned_text,
                    extracted={
                        "announcement_type": "采购意向",
                        "buyer_name": str(rec.get("buyer") or ""),
                        "budget_wan": rec.get("budget_wan"),
                        "summary": f"[采购意向] {rec.get('title', '')}",
                        "keyword_used": keyword,
                    },
                    raw_record=rec,
                )
            )

        return CollectorRunResult(
            total_remote=len(raw_list),
            items=items,
            errors=errors,
        )
```

---

## 6. 接入与验收自检清单

- [ ] 文件已放入 `backend/app/plugins/collectors/`，文件名不以 `_` 开头；
- [ ] 插件类继承自 `BaseCollectorPlugin`，`meta.plugin_id` 全局唯一；
- [ ] 已声明 `config_schema`，且 `collect()` 对入参做了类型转换与上下限校验；
- [ ] 所有返回项均包含有效 `source_url`，金额已统一折算为 `万元`（`budget_wan` / `win_wan`）；
- [ ] 已使用 `existing_url_hashes` 跳过重复详情页抓取，并设置了请求超时与间隔；
- [ ] 在「**系统管理 → 插件管理**」点击「**重新扫描插件目录**」可无报错识别，点击「**立即运行**」成功入库并出现在「意向和招标公告」中。
