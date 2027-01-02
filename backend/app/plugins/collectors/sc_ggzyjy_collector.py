from __future__ import annotations

import hashlib
import json
import time
import urllib.request
from datetime import datetime, timedelta
from typing import Any

from app.plugins.base import (
    BaseCollectorPlugin,
    CollectedItem,
    CollectorPluginMeta,
    CollectorRunResult,
    PluginConfigField,
    PluginQuickAction,
)
from app.services.sc_ggzyjy_crawler import (
    SC_GGZYJY_API_URL,
    SC_GGZYJY_BASE_URL,
    SC_GGZYJY_SOURCE_NAME,
    _fetch_detail_html,
    _html_to_text,
    _ssl_context,
    extract_key_info,
)


class ScGgzyjyCollectorPlugin(BaseCollectorPlugin):
    """四川省公共资源交易信息网标准采集器插件（支持按交易来源、分类与关键词采集）"""

    meta = CollectorPluginMeta(
        plugin_id="sc_ggzyjy_s004",
        name="公共资源交易公告采集器",
        version="1.2.0",
        author="DICT Horizon",
        logo="radar",
        logo_color="blue",
        description="按交易来源与关键词采集公开招投标与采购意向公告，自动访问详情页抽取预算、采购人与中标单位，并与在途商机比对。",
        source_type="bidding",
        base_url=f"{SC_GGZYJY_BASE_URL}/jyxx/transactionInfo.html",
        default_region="绵阳",
        default_industry="公共资源交易",
        default_schedule="30 7 * * *",
        quick_actions=[
            PluginQuickAction(
                action_id="refresh_recent",
                label="刷新招标公告",
                description="采集近 14 天最新公共资源交易公告并自动比对商机",
                icon="refresh",
                mount_target="radar",
                params_override={"days_back": 14, "max_items": 12},
            ),
            PluginQuickAction(
                action_id="deep_scan_30d",
                label="深度回溯 30 天",
                description="拉取近 30 天最多 24 条交易公告并全量抽取详情",
                icon="sparkles",
                mount_target="radar",
                params_override={"days_back": 30, "max_items": 24},
            ),
        ],
        config_schema=[
            PluginConfigField(
                key="keyword",
                label="检索关键词",
                field_type="string",
                default="",
                placeholder="如：智慧、信息化、平台（留空抓取全量）",
                description="留空抓取全量，填入关键词后仅采集标题匹配项目",
            ),
            PluginConfigField(
                key="trading_source",
                label="交易来源编码",
                field_type="string",
                default="S004",
                placeholder="如：S004",
                description="对应公开交易平台区域来源编码",
            ),
            PluginConfigField(
                key="category_prefix",
                label="交易分类前缀",
                field_type="string",
                default="002",
                placeholder="如：002",
                description="002 为工程建设与政府采购交易大类",
            ),
            PluginConfigField(
                key="days_back",
                label="回溯天数",
                field_type="number",
                default=30,
                description="抓取最近 N 天发布的公告（1~180）",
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

    def _fetch_page(
        self,
        *,
        pn: int,
        rn: int,
        start_time: str,
        end_time: str,
        keyword: str,
        trading_source: str,
        category_prefix: str,
    ) -> tuple[int, list[dict[str, Any]]]:
        payload = {
            "token": "",
            "pn": pn,
            "rn": rn,
            "sdt": "",
            "edt": "",
            "wd": keyword,
            "inc_wd": "",
            "exc_wd": "",
            "fields": "title" if keyword else "",
            "cnum": "",
            "sort": '{"ordernum":"0","webdate":"0"}',
            "ssort": "",
            "cl": 500,
            "terminal": "",
            "condition": [
                {
                    "fieldName": "tradingsourcevalue",
                    "equal": trading_source,
                    "notEqual": None,
                    "equalList": None,
                    "notEqualList": None,
                },
                {
                    "fieldName": "categorynum",
                    "equal": category_prefix,
                    "notEqual": None,
                    "equalList": None,
                    "notEqualList": None,
                    "isLike": True,
                    "likeType": 2,
                },
            ],
            "time": [
                {
                    "fieldName": "webdate",
                    "startTime": start_time,
                    "endTime": end_time,
                }
            ],
            "highlights": "",
            "statistics": None,
            "unionCondition": None,
            "accuracy": "",
            "noParticiple": "1",
            "searchRange": None,
            "noWd": not bool(keyword),
        }
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            SC_GGZYJY_API_URL,
            data=data,
            headers={
                "Accept": "application/json, text/javascript, */*; q=0.01",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                "Origin": SC_GGZYJY_BASE_URL,
                "Referer": f"{SC_GGZYJY_BASE_URL}/jyxx/transactionInfo.html",
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
                "X-Requested-With": "XMLHttpRequest",
                "Cookie": "userGuid=777375320",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=8, context=_ssl_context()) as resp:
                body = resp.read().decode("utf-8", errors="ignore")
        except Exception as exc:
            raise RuntimeError(
                "连接公共资源交易平台超时或被拒绝（若服务器位于海外，目标政务网站可能拦截海外 IP，建议配置国内代理或通过国内节点采集）"
            ) from exc
        parsed = json.loads(body)
        result = parsed.get("result") or {}
        return int(result.get("totalcount") or 0), list(result.get("records") or [])

    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        keyword = str(config.get("keyword") or "").strip()
        trading_source = str(config.get("trading_source") or "S004").strip()
        category_prefix = str(config.get("category_prefix") or "002").strip()
        days_back = max(1, min(180, int(config.get("days_back") or 30)))
        max_items = max(1, min(60, int(config.get("max_items") or 12)))

        now_local = datetime.now()
        start_str = (now_local - timedelta(days=days_back)).strftime("%Y-%m-%d 00:00:00")
        end_str = now_local.strftime("%Y-%m-%d 23:59:59")

        total_remote = 0
        pn = 0
        page_size = min(12, max_items)
        records: list[dict[str, Any]] = []
        while len(records) < max_items:
            total_remote, batch = self._fetch_page(
                pn=pn,
                rn=page_size,
                start_time=start_str,
                end_time=end_str,
                keyword=keyword,
                trading_source=trading_source,
                category_prefix=category_prefix,
            )
            if not batch:
                break
            records.extend(batch)
            pn += len(batch)
            if pn >= total_remote:
                break

        records = records[:max_items]
        items: list[CollectedItem] = []
        errors = 0
        seen_hashes = existing_url_hashes or set()
        deadline = time.monotonic() + 20.0

        for rec in records:
            link = str(rec.get("linkurl") or "").strip()
            if not link:
                continue
            detail_url = link if link.startswith("http") else f"{SC_GGZYJY_BASE_URL}{link}"
            url_hash = hashlib.sha256(detail_url.encode("utf-8")).hexdigest()

            if url_hash in seen_hashes or time.monotonic() >= deadline:
                cleaned_text = str(rec.get("content") or "")
            else:
                try:
                    raw_html = _fetch_detail_html(detail_url)
                    cleaned_text = _html_to_text(raw_html)
                    time.sleep(0.08)
                except Exception:
                    errors += 1
                    cleaned_text = str(rec.get("content") or "")

            extracted = extract_key_info(rec, cleaned_text)
            items.append(
                CollectedItem(
                    external_id=str(rec.get("id") or url_hash[:16]),
                    title=extracted["title"] or "未命名公共资源交易公告",
                    source_url=detail_url,
                    source_name=extracted["trading_source"],
                    published_at=extracted["webdate"],
                    region=extracted["region"],
                    industry=extracted["industry"],
                    department=extracted["buyer_name"] or extracted["trading_source"],
                    cleaned_text=cleaned_text,
                    extracted=extracted,
                    raw_record=rec,
                )
            )

        return CollectorRunResult(total_remote=total_remote, items=items, errors=errors)
