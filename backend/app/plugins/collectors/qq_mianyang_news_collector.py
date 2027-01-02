from __future__ import annotations

import hashlib
import html as html_lib
import json
import re
import ssl
import time
import urllib.request
from typing import Any

from app.plugins.base import (
    BaseCollectorPlugin,
    CollectedItem,
    CollectorPluginMeta,
    CollectorRunResult,
    PluginConfigField,
    PluginQuickAction,
)

QQ_MIANYANG_URL = "https://news.qq.com/d/mianyang"
QQ_MIANYANG_SOURCE_NAME = "腾讯新闻·绵阳频道"


def _ssl_ctx() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _http_get(url: str, timeout: int = 12) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Referer": QQ_MIANYANG_URL,
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_ctx()) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def _extract_jsonld_items(page_html: str) -> list[dict[str, Any]]:
    """解析腾讯新闻绵阳频道页内嵌的 Schema.org ItemList JSON-LD"""
    scripts = re.findall(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        page_html,
        flags=re.S | re.I,
    )
    results: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    for raw in scripts:
        raw_s = raw.strip()
        if not raw_s:
            continue
        try:
            data = json.loads(raw_s)
        except Exception:
            continue

        blocks = data if isinstance(data, list) else [data]
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            main = blk.get("mainEntity") if isinstance(blk.get("mainEntity"), dict) else blk
            elements = main.get("itemListElement") if isinstance(main, dict) else None
            if not isinstance(elements, list):
                continue
            for el in elements:
                if not isinstance(el, dict):
                    continue
                item = el.get("item") if isinstance(el.get("item"), dict) else el
                url = str(item.get("url") or el.get("url") or "").strip()
                title = str(item.get("name") or el.get("name") or "").strip()
                if not url or not title or url in seen_urls:
                    continue
                seen_urls.add(url)
                author_obj = item.get("author")
                author = (
                    str(author_obj.get("name") or "")
                    if isinstance(author_obj, dict)
                    else str(author_obj or "")
                )
                pub = str(item.get("datePublished") or "").strip()
                if "T" in pub:
                    pub = pub[:19].replace("T", " ")
                results.append(
                    {
                        "url": url,
                        "title": html_lib.unescape(title),
                        "author": html_lib.unescape(author) or QQ_MIANYANG_SOURCE_NAME,
                        "published_at": pub,
                        "description": html_lib.unescape(str(item.get("description") or "")).strip(),
                    }
                )
    return results


def _extract_article_text(article_html: str, fallback_desc: str) -> str:
    """从腾讯新闻详情页提取正文段落"""
    paras = re.findall(r'<p[^>]*class="[^"]*one-p[^"]*"[^>]*>(.*?)</p>', article_html, flags=re.S)
    if not paras:
        paras = re.findall(r"<p[^>]*>(.*?)</p>", article_html, flags=re.S)

    cleaned_paras: list[str] = []
    for p in paras:
        txt = html_lib.unescape(re.sub(r"<[^>]+>", "", p)).strip()
        txt = re.sub(r"\s+", " ", txt)
        if len(txt) >= 12 and "腾讯新闻" not in txt and "Copyright" not in txt:
            cleaned_paras.append(txt)
        if len(cleaned_paras) >= 25:
            break

    full = "\n".join(cleaned_paras)
    return full if len(full) > len(fallback_desc) else fallback_desc


def _extract_orgs(text: str) -> list[str]:
    """抽取新闻中提及的政府部门、企事业单位与集团名称"""
    pattern = re.compile(
        r"([\u4e00-\u9fa5]{2,20}(?:股份有限公司|有限责任公司|有限公司|集团公司|集团|委员会|人民政府|政府|管理局|总队|支队|医院|中学|小学|学院|大学|中心|局|厅|办))"
    )
    bad_prefixes = (
        "发布于四川", "发布于", "收费时间以", "记者", "据悉", "目前", "今年", "日前", "近日",
        "根据", "按照", "以及", "通过", "推进", "加快", "然后前往", "前往", "联合",
    )
    bad_substrings = ("骗局", "格局", "举办", "怎么办", "尝试", "张贴", "心里", "妈妈", "丈夫", "记者")
    bad_exact = {
        "人民政府", "有限公司", "有限责任公司", "股份有限公司", "委员会", "管理局", "中心",
        "集团", "医院", "学校", "政府", "新闻办", "办公厅",
    }
    found: list[str] = []
    for m in pattern.finditer(text[:3000]):
        org = m.group(1).strip()
        if any(bs in org for bs in bad_substrings):
            continue
        for bp in bad_prefixes:
            if org.startswith(bp):
                org = org[len(bp) :]
        if len(org) < 4 or len(org) > 26 or org in bad_exact:
            continue
        if org not in found:
            found.append(org)
        if len(found) >= 8:
            break
    return found


def _extract_opportunity_clues(title: str, text: str) -> list[str]:
    """提取新闻中隐含的项目建设、投资、开通、改造与信息化商机线索"""
    combined = f"{title}。{text[:2000]}"
    sentences = re.split(r"[。！？\n]+", combined)
    clue_keywords = (
        "投资", "亿元", "万元", "开工", "投产", "签约", "建设", "改造", "升级",
        "扩容", "试点", "数字化", "智能化", "信息化", "智慧", "开通", "试运行",
        "项目", "园区", "采购", "招标", "成立", "揭牌", "规划", "推进",
    )
    clues: list[str] = []
    for s in sentences:
        s_clean = s.strip()
        if len(s_clean) < 10:
            continue
        if any(k in s_clean for k in clue_keywords):
            snippet = s_clean[:95] + ("..." if len(s_clean) > 95 else "")
            if snippet not in clues:
                clues.append(snippet)
        if len(clues) >= 3:
            break
    return clues


def _recommend_dict_business(title: str, text: str) -> tuple[str, list[dict[str, str]]]:
    """基于行业与场景关键词，输出运营商政企 DICT 业务切入推荐"""
    combined = f"{title} {text[:1500]}"
    rules: list[tuple[str, list[str], str, str, str]] = [
        (
            "智慧交通",
            ["高速", "公路", "交通", "枢纽", "互通", "隧道", "桥梁", "客运", "铁路", "物流"],
            "智慧交通 / 5G+高速视频云监测 / 车路协同专网",
            "高",
            "涉及路网开通、执法或枢纽建设，可切入沿线视频回传专线、AI 事件监测与融合通信。",
        ),
        (
            "智慧医疗",
            ["医院", "卫健", "医疗", "卫生院", "疾控", "医保", "康养", "诊疗"],
            "智慧医疗 / 医疗影像云 / 5G 远程诊疗专网",
            "高",
            "医疗机构扩容或信息化升级，可切入等保上云、院区 5G 专网与智慧病房。",
        ),
        (
            "智慧教育",
            ["学校", "中学", "小学", "教育", "校园", "学院", "大学", "研学"],
            "智慧教育 / AI 校园安防与明厨亮灶 / 教育专网",
            "中",
            "校园建设或教育活动场景，可切入智慧教室、平安校园视频云与千兆校园专网。",
        ),
        (
            "数字政府",
            ["政府", "政务", "执法", "公安", "应急", "消防", "防汛", "治理", "大厅", "雪亮"],
            "数字政府 / 信创政务云 / 应急融合通信与雪亮工程",
            "高",
            "政务及公共安全领域，可重点切入政务云扩容、视频汇聚平台与移动执法终端。",
        ),
        (
            "工业园区",
            ["园区", "工业", "制造", "工厂", "产线", "能源", "电力", "光伏", "算力", "低空", "无人机"],
            "5G 全连接工厂 / 工业互联网专网 / 智算算力托管",
            "高",
            "重点产业与园区项目，可切入 5G 专网切片、园区智慧安防、能耗物联网与算力租赁。",
        ),
        (
            "智慧农林水利",
            ["农业", "林业", "水利", "水库", "农田", "乡村", "生态", "环保", "河道", "文旅", "景区"],
            "智慧农林水利物联网 / 智慧文旅大数据与视频监控",
            "中",
            "农林水利及文旅场景，可切入远程传感监测、森林防火视频云与景区客流大数据。",
        ),
    ]

    recs: list[dict[str, str]] = []
    matched_industry = "绵阳政企动态"
    for ind, kws, product, priority, reason in rules:
        hit_kws = [k for k in kws if k in combined]
        if hit_kws:
            if matched_industry == "绵阳政企动态":
                matched_industry = ind
            recs.append(
                {
                    "industry": ind,
                    "product": product,
                    "priority": priority,
                    "reason": f"命中关键词[{','.join(hit_kws[:3])}]：{reason}",
                }
            )
        if len(recs) >= 3:
            break

    if not recs:
        recs.append(
            {
                "industry": "政企通用",
                "product": "政企精品专线 / 移动云基础资源 / 企微云办公",
                "priority": "中",
                "reason": "常规本地企事业单位动态，可结合客户拜访切入基础专线、云主机与安全防护。",
            }
        )
    return matched_industry, recs


class QqMianyangNewsCollectorPlugin(BaseCollectorPlugin):
    """腾讯新闻·绵阳频道标准采集器插件（提取集团、商机线索与 DICT 业务推荐）"""

    meta = CollectorPluginMeta(
        plugin_id="qq_mianyang_news",
        name="区域行业新闻采集器",
        version="1.2.0",
        author="DICT Horizon",
        logo="newspaper",
        logo_color="emerald",
        description="抓取公开区域新闻资讯，自动清洗正文并提取提及的集团单位、潜在商机线索与运营商 DICT 业务切入推荐。",
        source_type="news",
        base_url=QQ_MIANYANG_URL,
        default_region="绵阳",
        default_industry="政企行业动态",
        default_schedule="30 7 * * *",
        quick_actions=[
            PluginQuickAction(
                action_id="refresh_news",
                label="刷新新闻",
                description="立即拉取最新行业新闻并提取集团与商机推荐",
                icon="refresh",
                mount_target="signals",
                params_override={"max_items": 15},
            ),
            PluginQuickAction(
                action_id="quick_top10",
                label="快采最新 10 条",
                description="快速抓取最新 10 条新闻资讯",
                icon="sparkles",
                mount_target="signals",
                params_override={"max_items": 10},
            ),
        ],
        config_schema=[
            PluginConfigField(
                key="keyword",
                label="过滤关键词",
                field_type="string",
                default="",
                placeholder="如：园区、高速、数字化（留空抓取全量）",
                description="留空抓取全部新闻，填入关键词后仅保留相关资讯",
            ),
            PluginConfigField(
                key="max_items",
                label="单次最大条数",
                field_type="number",
                default=15,
                description="单次抓取条数上限（1~30）",
            ),
        ],
    )

    def collect(
        self,
        config: dict[str, Any],
        existing_url_hashes: set[str] | None = None,
    ) -> CollectorRunResult:
        keyword = str(config.get("keyword") or "").strip()
        max_items = max(1, min(30, int(config.get("max_items") or 15)))
        seen_hashes = existing_url_hashes or set()

        page_html = _http_get(QQ_MIANYANG_URL, timeout=12)
        raw_items = _extract_jsonld_items(page_html)
        total_remote = len(raw_items)

        if keyword:
            raw_items = [
                it
                for it in raw_items
                if keyword in it["title"] or keyword in it["description"]
            ]

        raw_items = raw_items[:max_items]
        items: list[CollectedItem] = []
        errors = 0

        for it in raw_items:
            url = it["url"]
            url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()
            if url_hash in seen_hashes:
                cleaned_text = it["description"]
            else:
                try:
                    art_html = _http_get(url, timeout=12)
                    cleaned_text = _extract_article_text(art_html, it["description"])
                    time.sleep(0.15)
                except Exception:
                    errors += 1
                    cleaned_text = it["description"]

            title = it["title"]
            mentioned_orgs = _extract_orgs(f"{title} {cleaned_text}")
            opp_clues = _extract_opportunity_clues(title, cleaned_text)
            industry, biz_recs = _recommend_dict_business(title, cleaned_text)
            region = "平武" if ("平武" in title or "平武" in cleaned_text[:600]) else "绵阳"

            # 商机价值评分（0~100）
            value_score = 30
            if mentioned_orgs:
                value_score += min(25, len(mentioned_orgs) * 8)
            if opp_clues:
                value_score += min(25, len(opp_clues) * 10)
            if any(r["priority"] == "高" for r in biz_recs):
                value_score += 20
            value_score = min(100, value_score)

            top_rec = biz_recs[0]["product"] if biz_recs else ""
            summary_parts = [f"[{industry}]"]
            if mentioned_orgs:
                summary_parts.append(f"涉及集团/单位：{'、'.join(mentioned_orgs[:3])}")
            if top_rec:
                summary_parts.append(f"推荐业务：{top_rec}")
            summary = " | ".join(summary_parts)

            ext_id = url.rstrip("/").split("/")[-1]
            items.append(
                CollectedItem(
                    external_id=ext_id,
                    title=title,
                    source_url=url,
                    source_name=it["author"] or QQ_MIANYANG_SOURCE_NAME,
                    published_at=it["published_at"],
                    region=region,
                    industry=industry,
                    department=mentioned_orgs[0] if mentioned_orgs else it["author"],
                    cleaned_text=cleaned_text,
                    extracted={
                        "announcement_type": "行业动态",
                        "trading_source": it["author"] or QQ_MIANYANG_SOURCE_NAME,
                        "region": region,
                        "industry": industry,
                        "mentioned_orgs": mentioned_orgs,
                        "opportunity_clues": opp_clues,
                        "business_recommendations": biz_recs,
                        "opportunity_value_score": value_score,
                        "summary": summary[:480],
                    },
                    raw_record=it,
                )
            )

        return CollectorRunResult(total_remote=total_remote, items=items, errors=errors)
