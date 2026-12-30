# DICT Horizon 采集器插件开发规范

将任意符合规范的 `.py` 文件放入本目录（`backend/app/plugins/collectors/`），即可在「系统管理 → 插件管理」中点击 **重新扫描插件目录** 自动接入，无需修改主程序代码。

## 插件最小模板

```python
from typing import Any
from app.plugins.base import (
    BaseCollectorPlugin,
    CollectedItem,
    CollectorPluginMeta,
    CollectorRunResult,
    PluginConfigField,
)


class MyCustomCollector(BaseCollectorPlugin):
    meta = CollectorPluginMeta(
        plugin_id="my_custom_source",          # 全局唯一插件 ID
        name="自定义公开情报采集器",
        version="1.0.0",
        author="你的名字",
        description="采集指定公开网站并提取关键信息",
        source_type="bidding",                 # bidding | gov_open | policy | news
        base_url="https://example.gov.cn",
        default_region="示例区域",
        default_industry="数字政府",
        config_schema=[
            PluginConfigField(key="keyword", label="关键词", field_type="string", default=""),
            PluginConfigField(key="max_items", label="最大条数", field_type="number", default=10),
        ],
    )

    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        keyword = str(config.get("keyword") or "")
        # ... 发起公开 HTTP 请求并解析 ...
        return CollectorRunResult(
            total_remote=1,
            items=[
                CollectedItem(
                    external_id="demo-001",
                    title=f"示例项目公告 {keyword}",
                    source_url="https://example.gov.cn/notice/1",
                    source_name=self.meta.name,
                    published_at="2026-12-31 09:00:00",
                    region="示例区域",
                    industry="数字政府",
                    department="某政务服务机构",
                    cleaned_text="正文内容...",
                    extracted={
                        "announcement_type": "招标公告",
                        "buyer_name": "某政务服务机构",
                        "budget_wan": 120.0,
                        "summary": "示例摘要",
                    },
                )
            ],
        )
```

## 平台自动接管的能力
插件只需专注「按参数采集并返回 `CollectorRunResult`」，平台会自动完成：
1. 去重入库 `raw_document` 与 `policy_signal`；
2. 与系统内所有商机/项目进行智能比对并标记命中结果；
3. 纳入每日 07:30 定时调度与「商机雷达 / 项目详情」展示；
4. 前端动态渲染 `config_schema` 参数表单、启停控制与审计日志留痕。
