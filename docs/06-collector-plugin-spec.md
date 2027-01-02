# DICT Horizon 插件接入规范指引（v2.0）

> 适用对象：数据采集、外部情报与能力扩展插件开发者  
> 插件扫描目录：`backend/app/plugins/collectors/`  
> 管理工作台：系统管理 → **插件管理** (`/plugins`)

---

## 1. 架构理念

DICT Horizon 采用 **“目录自动发现 + 元信息驱动 UI + 跨模块快捷能力挂载”** 的插件体系：
1. 开发者只需在 `backend/app/plugins/collectors/` 放置一个符合规范的 `.py` 文件；
2. 无需修改后端路由或前端页面代码，点击「重新扫描插件目录」即可自动注册；
3. 系统将自动完成：
   - 在 **插件管理 (`/plugins`)** 中以卡片形式渲染 **Logo、插件名称、描述、调度规则、快捷操作与配置参数页面**；
   - 将插件声明的 **快捷操作（`quick_actions`）** 按 `mount_target` 自动挂载到对应业务模块顶部（例如新闻采集插件在「行业动态」页面自动展示「刷新新闻」按钮）；
   - 自动持久化配置、按 **调度** 定时执行、去重入库、关联商机比对与全链路审计留痕。

---

## 2. 插件元信息规范（`CollectorPluginMeta`）

每个插件必须继承 `BaseCollectorPlugin`，并声明类属性 `meta: CollectorPluginMeta`：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `plugin_id` | `str` | 是 | 全局唯一英文标识（小写字母+数字+下划线），如 `regional_news_collector` |
| `name` | `str` | 是 | 规范中文展示名称，直接显示在插件卡片与快捷操作提示中 |
| `version` | `str` | 是 | 语义化版本号，如 `1.2.0` |
| `author` | `str` | 否 | 作者或维护团队名称 |
| `logo` | `str` | 是 | 插件 Logo：支持内置图标名（`radar` / `newspaper` / `globe` / `database` / `puzzle`）或外部图片 URL（`https://...`） |
| `logo_color` | `str` | 否 | Logo 主题色：`blue` / `emerald` / `violet` / `amber` / `rose` |
| `description` | `str` | 是 | 简洁清晰的功能描述（建议 30~80 字），展示在插件卡片中 |
| `source_type` | `str` | 是 | 数据类型：`bidding`（招投标）/ `news`（行业新闻）/ `gov_open`（政务公开）/ `policy`（政策） |
| `base_url` | `str` | 否 | 公开目标站点地址 |
| `default_region` | `str` | 否 | 默认区域回退值 |
| `default_industry` | `str` | 否 | 默认行业回退值 |
| `default_schedule` | `str` | 否 | 默认**调度**表达式（5 位标准分时日月周，如 `30 7 * * *` 表示每日 07:30），可在插件配置页面随时调整或暂停调度 |
| `quick_actions` | `list[PluginQuickAction]` | 否 | 对外暴露的**快捷操作**能力入口（详见第 3 节） |
| `config_schema` | `list[PluginConfigField]` | 否 | 动态**配置参数页面**表单声明（详见第 4 节） |

---

## 3. 快捷操作与跨模块挂载规范（`PluginQuickAction`）

插件通过 `quick_actions` 声明对外能力入口。这些按钮不仅出现在「插件管理」卡片上，还会自动渲染到指定业务模块的顶部操作栏：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `action_id` | `str` | 是 | 插件内唯一动作标识，如 `refresh_news` |
| `label` | `str` | 是 | 按钮展示名称（建议 2~6 字），如 `刷新新闻`、`采集招标公告` |
| `description` | `str` | 否 | 悬停提示与能力说明 |
| `icon` | `str` | 否 | 按钮图标：`refresh` / `radar` / `newspaper` / `sparkles` / `play` |
| `mount_target` | `str` | 是 | 对外挂载的目标业务模块：`radar`（意向和招标公告）、`signals`（行业动态）、`projects`（项目管理）、`customers`（客户管理）、`global`（全局） |
| `params_override` | `dict` | 否 | 点击该快捷操作时覆盖的运行参数，如 `{"max_items": 15}` |

> 当插件在「插件管理」中被**停用**时，其挂载到业务模块的所有快捷操作按钮会自动隐藏。

---

## 4. 配置参数页面规范（`PluginConfigField`）

插件配置页面会根据 `config_schema` 自动渲染对应表单控件，并内置「启用开关」与「**调度**设置」区块：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `key` | `str` | 是 | 参数键名，将原样传入 `collect(config)` |
| `label` | `str` | 是 | 配置项中文标题 |
| `field_type` | `str` | 是 | 控件类型：`string`（文本输入）、`number`（数字输入）、`boolean`（复选开关）、`select`（下拉选择） |
| `default` | `Any` | 是 | 默认值 |
| `placeholder` | `str` | 否 | 输入框占位提示 |
| `description` | `str` | 否 | 参数下方帮助说明 |
| `options` | `list[str]` | 否 | 当 `field_type="select"` 时的下拉选项列表 |

---

## 5. 完整最小可运行插件模板

将以下文件保存为 `backend/app/plugins/collectors/my_collector.py`，然后到 **插件管理 (`/plugins`)** 点击「重新扫描插件目录」即可生效：

```python
from __future__ import annotations

from typing import Any

from app.plugins.base import (
    BaseCollectorPlugin,
    CollectedItem,
    CollectorPluginMeta,
    CollectorRunResult,
    PluginConfigField,
    PluginQuickAction,
)


class MyCustomCollectorPlugin(BaseCollectorPlugin):
    meta = CollectorPluginMeta(
        plugin_id="my_custom_collector",
        name="公开采购意向采集器",
        version="1.0.0",
        author="DICT Team",
        logo="globe",
        logo_color="violet",
        description="按关键词采集公开采购意向信息并自动提取采购单位与预算线索。",
        source_type="bidding",
        base_url="https://example.gov.cn/notices",
        default_region="示例区域",
        default_industry="数字政府",
        default_schedule="30 7 * * *",
        quick_actions=[
            PluginQuickAction(
                action_id="refresh_latest",
                label="刷新采购意向",
                description="立即拉取最新 10 条采购意向公告",
                icon="refresh",
                mount_target="radar",
                params_override={"max_items": 10},
            ),
        ],
        config_schema=[
            PluginConfigField(
                key="keyword",
                label="检索关键词",
                field_type="string",
                default="",
                placeholder="如：数字化、平台",
                description="留空采集全量，填入关键词按标题过滤",
            ),
            PluginConfigField(
                key="max_items",
                label="单次最大条数",
                field_type="number",
                default=12,
                description="单次采集数量上限（1~50）",
            ),
        ],
    )

    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        keyword = str(config.get("keyword") or "").strip()
        max_items = max(1, min(50, int(config.get("max_items") or 12)))

        # 在此处发起合法公开 HTTP 请求并解析为 CollectedItem 列表
        items: list[CollectedItem] = []
        return CollectorRunResult(total_remote=len(items), items=items[:max_items], errors=0)
```

---

## 6. 合规与工程约束
1. **仅采集公开合法数据**：严禁绕过登录鉴权、反爬验证或采集个人隐私数据，遵守目标站点 `robots.txt` 与限流规范；
2. **控制请求频率**：访问详情页时应结合 `existing_url_hashes` 跳过已入库记录，并设置合理间隔与超时；
3. **无状态幂等**：`collect()` 方法禁止修改全局共享状态，所有运行参数均通过 `config` 传入。
