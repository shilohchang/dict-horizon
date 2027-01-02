from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class PluginConfigField:
    """插件可配置参数声明，用于插件配置页面自动渲染表单"""

    key: str
    label: str
    field_type: str = "string"  # string | number | boolean | select
    default: Any = ""
    description: str = ""
    placeholder: str = ""
    options: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "field_type": self.field_type,
            "default": self.default,
            "description": self.description,
            "placeholder": self.placeholder,
            "options": list(self.options),
        }


@dataclass
class PluginQuickAction:
    """插件对外暴露的快捷操作入口，可在插件卡片与目标业务模块页面（mount_target）中直接展示并触发"""

    action_id: str
    label: str
    description: str = ""
    icon: str = "play"  # play | refresh | radar | newspaper | sparkles
    mount_target: str = ""  # radar | signals | projects | customers | global
    params_override: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "action_id": self.action_id,
            "label": self.label,
            "description": self.description,
            "icon": self.icon,
            "mount_target": self.mount_target,
            "params_override": dict(self.params_override),
        }


@dataclass
class CollectorPluginMeta:
    """采集器插件标准元信息规范（含 Logo、名称、描述、调度、快捷操作与配置表单）"""

    plugin_id: str
    name: str
    version: str = "1.0.0"
    author: str = "DICT Horizon"
    logo: str = "puzzle"  # 内置图标名（radar/newspaper/globe/database/puzzle）或图片 URL
    logo_color: str = "blue"  # blue | emerald | violet | amber | rose
    description: str = ""
    source_type: str = "bidding"  # bidding | gov_open | policy | news
    base_url: str = ""
    default_region: str = "默认区域"
    default_industry: str = "公共资源交易"
    default_schedule: str = "30 7 * * *"
    quick_actions: list[PluginQuickAction] = field(default_factory=list)
    config_schema: list[PluginConfigField] = field(default_factory=list)

    def default_config(self) -> dict[str, Any]:
        return {f.key: f.default for f in self.config_schema}

    def to_dict(self) -> dict[str, Any]:
        return {
            "plugin_id": self.plugin_id,
            "name": self.name,
            "version": self.version,
            "author": self.author,
            "logo": self.logo,
            "logo_color": self.logo_color,
            "description": self.description,
            "source_type": self.source_type,
            "base_url": self.base_url,
            "default_region": self.default_region,
            "default_industry": self.default_industry,
            "default_schedule": self.default_schedule,
            "quick_actions": [a.to_dict() for a in self.quick_actions],
            "config_schema": [f.to_dict() for f in self.config_schema],
        }


@dataclass
class CollectedItem:
    """所有采集器插件统一返回的标准化项目条目"""

    external_id: str
    title: str
    source_url: str
    source_name: str
    published_at: str = ""
    region: str = ""
    industry: str = ""
    department: str = ""
    cleaned_text: str = ""
    extracted: dict[str, Any] = field(default_factory=dict)
    raw_record: dict[str, Any] = field(default_factory=dict)


@dataclass
class CollectorRunResult:
    """采集器单次运行的标准返回结果"""

    total_remote: int = 0
    items: list[CollectedItem] = field(default_factory=list)
    errors: int = 0


class BaseCollectorPlugin(ABC):
    """
    DICT Horizon 标准采集器插件基类。
    新插件只需继承此类、填写 meta（含 logo/name/description/default_schedule/quick_actions/config_schema）
    并实现 collect(config) -> CollectorRunResult，放入 backend/app/plugins/collectors/ 目录即可自动接入。
    """

    meta: CollectorPluginMeta

    @abstractmethod
    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        """
        根据传入参数（如 keyword, days_back, max_items 等）采集数据并返回标准化结果。
        """
        raise NotImplementedError
