from __future__ import annotations

import hashlib
import html as html_lib
import json
import re
import ssl
import time
import urllib.request
from datetime import datetime, timedelta
from difflib import SequenceMatcher
from html.parser import HTMLParser
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.rbac import AuthUser
from app.models.entities import (
    DataSource,
    DictProject,
    Opportunity,
    PolicySignal,
    RawDocument,
    SystemTaskRun,
)
from app.services.audit import write_audit_log

SC_GGZYJY_API_URL = (
    "https://ggzyjy.sc.gov.cn/inteligentsearch/rest/esinteligentsearch/getFullTextDataNew"
)
SC_GGZYJY_BASE_URL = "https://ggzyjy.sc.gov.cn"
SC_GGZYJY_SOURCE_NAME = "四川省公共资源交易信息网（绵阳 S004）"


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip = False
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in ("script", "style", "noscript", "head"):
            self._skip = True

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in ("script", "style", "noscript", "head"):
            self._skip = False
        elif tag.lower() in ("p", "div", "tr", "li", "br", "h1", "h2", "h3", "h4", "td", "th"):
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip:
            text = data.strip()
            if text:
                self._chunks.append(text)

    def get_text(self) -> str:
        raw = " ".join(self._chunks)
        raw = html_lib.unescape(raw)
        lines = [re.sub(r"[ \t\u3000]+", " ", ln).strip() for ln in raw.splitlines()]
        return "\n".join(ln for ln in lines if ln)


def _html_to_text(raw_html: str) -> str:
    parser = _TextExtractor()
    parser.feed(raw_html)
    return parser.get_text()


def _ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _parse_money_to_wan(text: str) -> tuple[str, float | None]:
    """解析金额文本并统一折算为万元"""
    if not text:
        return "", None
    clean = text.replace(",", "").replace("，", "").strip()
    m = re.search(r"(\d+(?:\.\d+)?)\s*(亿元|亿|万元|万|元)?", clean)
    if not m:
        return text[:40], None
    val = float(m.group(1))
    unit = m.group(2) or "元"
    if "亿" in unit:
        wan = round(val * 10000, 2)
    elif "万" in unit:
        wan = round(val, 2)
    else:
        wan = round(val / 10000, 2) if val >= 1000 else round(val, 2)
    return f"{m.group(1)}{unit}", wan


def _first_match(text: str, patterns: list[str], max_len: int = 80) -> str:
    for pat in patterns:
        m = re.search(pat, text)
        if m:
            val = m.group(1).strip(" ：:；;。，,\t\r\n")
            val = re.sub(r"\s+", " ", val)
            if val and len(val) <= max_len:
                return val
    return ""


def _infer_announcement_type(title: str, categorynum: str) -> str:
    if "中标结果" in title or "成交结果" in title or "结果公告" in title:
        return "中标结果公告"
    if "候选人" in title:
        return "中标候选人公示"
    if "更正" in title or "变更" in title or "澄清" in title or "补遗" in title:
        return "更正/澄清公告"
    if "招标公告" in title or "采购公告" in title or "磋商" in title or "询价" in title:
        return "招标/采购公告"
    if "流标" in title or "废标" in title or "终止" in title:
        return "终止/流标公告"
    cat_map = {
        "002001001": "招标公告",
        "002001006": "中标候选人公示",
        "002001008": "中标结果公告",
        "002002001": "政府采购公告",
        "002002003": "采购结果公告",
    }
    return cat_map.get(categorynum, "公共资源交易公告")


def _infer_industry(title: str, text: str) -> str:
    combined = f"{title} {text[:600]}"
    rules = [
        ("数字政府", ["政务", "大数据", "雪亮", "智慧城市", "数字政府", "一网统管", "网格", "应急"]),
        ("智慧医疗", ["医院", "卫健", "医疗", "卫生院", "疾控", "医药", "医保"]),
        ("智慧教育", ["学校", "中学", "小学", "教育", "校园", "职业学院", "幼儿园"]),
        ("智慧交通", ["高速", "交通", "公路", "道路", "桥梁", "隧道", "客运", "轨交"]),
        ("智慧农林水利", ["水利", "水库", "农业", "林业", "灌区", "河道", "高标准农田", "乡村振兴"]),
        ("DICT信息化", ["信息化", "数字化", "软件", "系统集成", "机房", "网络", "算力", "云平台", "视频监控", "物联网", "5G", "通信"]),
        ("工程建设", ["施工", "总承包", "工程", "建筑", "装修", "设计施工"]),
    ]
    for ind, kws in rules:
        if any(k in combined for k in kws):
            return ind
    return "公共资源交易"


def extract_key_info(record: dict[str, Any], detail_text: str) -> dict[str, Any]:
    """从列表记录与详情页正文中提取项目关键信息"""
    title = (record.get("titlenew") or record.get("title") or "").strip()
    snippet = (record.get("content") or "").strip()
    full_text = detail_text if len(detail_text) > len(snippet) else snippet
    flat = re.sub(r"\s+", " ", full_text)

    buyer = _first_match(
        flat,
        [
            r"(?:招标人|采购人|建设单位|业主单位|项目业主)(?:名称)?[：:\s]+([^\s，,。；;（(]{2,40})",
            r"招\s*标\s*人[：:\s]+([^\s，,。；;]{2,40})",
        ],
    )
    agency = _first_match(
        flat,
        [
            r"(?:招标代理机构|采购代理机构|代理机构)(?:名称)?[：:\s]+([^\s，,。；;（(]{2,45})",
        ],
    )
    winner = _first_match(
        flat,
        [
            r"(?:中标单位|中标人|成交供应商|第一中标候选人)(?:名称)?[：:\s]+([^\s，,。；;（(]{2,45})",
        ],
    )
    budget_raw = _first_match(
        flat,
        [
            r"(?:招标控制价|预算金额|最高限价|估算总投资|投资估算|采购预算)(?:（[^）]*）|\([^)]*\))?[：:\s]*([0-9,\.]+(?:\s*(?:亿元|亿|万元|万|元))?)",
        ],
        max_len=40,
    )
    win_raw = _first_match(
        flat,
        [
            r"(?:中标金额|中标价|成交金额|投标报价)(?:（[^）]*）|\([^)]*\))?[：:\s]*([0-9,\.]+(?:\s*(?:亿元|亿|万元|万|元))?)",
        ],
        max_len=40,
    )
    bid_time = _first_match(
        flat,
        [
            r"(?:开标时间|投标截止时间|定标时间|响应文件提交截止时间)[：:\s]+(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}[日]?(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?)",
        ],
        max_len=32,
    )
    phone = _first_match(
        flat,
        [
            r"(?:联系方式|联系电话|电话)[：:\s]+([0-9\-]{7,20})",
        ],
        max_len=24,
    )

    budget_text, budget_wan = _parse_money_to_wan(budget_raw)
    win_text, win_wan = _parse_money_to_wan(win_raw)
    categorynum = str(record.get("categorynum") or "")
    ann_type = _infer_announcement_type(title, categorynum)
    industry = _infer_industry(title, flat)
    region = "平武" if ("平武" in title or "平武" in flat[:500]) else "绵阳"

    summary_parts = [f"[{ann_type}]"]
    if buyer:
        summary_parts.append(f"招标/采购人：{buyer}")
    if budget_wan is not None:
        summary_parts.append(f"预算/控制价：{budget_wan}万元")
    if winner:
        summary_parts.append(f"中标人：{winner}")
    if win_wan is not None:
        summary_parts.append(f"中标金额：{win_wan}万元")
    if bid_time:
        summary_parts.append(f"时间：{bid_time}")
    summary = " | ".join(summary_parts)
    if len(summary_parts) <= 1 and snippet:
        summary = f"[{ann_type}] {snippet[:180]}"

    return {
        "title": title,
        "announcement_type": ann_type,
        "categorynum": categorynum,
        "trading_source": record.get("zhuanzai") or "绵阳市公共资源交易服务中心",
        "region": region,
        "industry": industry,
        "buyer_name": buyer,
        "agency_name": agency,
        "winner_name": winner,
        "budget_text": budget_text,
        "budget_wan": budget_wan,
        "win_text": win_text,
        "win_wan": win_wan,
        "bid_open_time": bid_time,
        "contact_phone": phone,
        "webdate": record.get("webdate") or record.get("infodate") or "",
        "summary": summary[:480],
    }


def _tokenize_cn(text: str) -> set[str]:
    cleaned = re.sub(r"[^\u4e00-\u9fa5a-zA-Z0-9]", "", text or "").lower()
    stop_words = {
        "项目", "建设", "采购", "服务", "系统", "平台", "工程", "招标", "公告", "结果",
        "中标", "绵阳", "绵阳市", "四川", "四川省", "有限公司", "公开", "一期", "二期",
    }
    grams: set[str] = set()
    for i in range(max(0, len(cleaned) - 1)):
        g = cleaned[i : i + 2]
        if g not in stop_words:
            grams.add(g)
    return grams


def compare_item_with_opportunities(
    extracted: dict[str, Any],
    cleaned_text: str,
    opportunities: list[Opportunity],
    projects: list[DictProject],
) -> list[dict[str, Any]]:
    """将采集到的公共资源交易项目与系统内商机、项目进行比对"""
    title = extracted.get("title") or ""
    buyer = extracted.get("buyer_name") or ""
    title_tokens = _tokenize_cn(title)
    text_head = (cleaned_text or "")[:1200]
    matches: list[dict[str, Any]] = []

    def _eval_candidate(
        *,
        entity_type: str,
        entity_id: int,
        code: str,
        name: str,
        customer_name: str,
        industry: str,
        amount_wan: float | None,
    ) -> None:
        score = 0.0
        reasons: list[str] = []

        # 1) 编码命中
        if code and len(code) >= 6 and code in text_head:
            score += 65.0
            reasons.append(f"正文命中编码 {code}")

        # 2) 名称相似度 + 词元重合
        cand_tokens = _tokenize_cn(name)
        if title_tokens and cand_tokens:
            overlap = len(title_tokens & cand_tokens)
            union = len(title_tokens | cand_tokens)
            jaccard = overlap / union if union else 0.0
            seq = SequenceMatcher(None, title[:60], name[:60]).ratio()
            name_sim = max(jaccard, seq)
            if name_sim >= 0.45:
                pts = round(min(55.0, name_sim * 75.0), 1)
                score += pts
                reasons.append(f"名称相似度 {int(name_sim * 100)}%")
            elif overlap >= 3:
                score += min(32.0, overlap * 6.0)
                reasons.append(f"名称命中 {overlap} 个关键片段")

        # 3) 采购人/客户单位匹配
        if customer_name and len(customer_name) >= 4:
            short_cust = customer_name.replace("四川省", "").replace("绵阳市", "")
            if (buyer and (buyer in customer_name or customer_name in buyer or short_cust in buyer)) or (
                short_cust in title or short_cust in text_head
            ):
                score += 35.0
                reasons.append(f"客户/招标人匹配：{customer_name}")

        # 4) 同行业加分
        if industry and extracted.get("industry") and industry == extracted.get("industry"):
            score += 8.0

        if score >= 35.0:
            alert_hint = ""
            if extracted.get("winner_name"):
                alert_hint = f"已出中标人：{extracted['winner_name']}"
                if extracted.get("win_wan") is not None:
                    alert_hint += f"（{extracted['win_wan']}万）"
            elif extracted.get("budget_wan") is not None:
                alert_hint = f"公告预算/控制价：{extracted['budget_wan']}万"

            matches.append(
                {
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "code": code,
                    "name": name,
                    "customer_name": customer_name,
                    "amount_wan": amount_wan,
                    "match_score": round(min(100.0, score), 1),
                    "reasons": reasons,
                    "alert_hint": alert_hint,
                }
            )

    for opp in opportunities:
        _eval_candidate(
            entity_type="opportunity",
            entity_id=opp.id,
            code=opp.opportunity_code,
            name=opp.name,
            customer_name=opp.customer_name,
            industry=opp.industry,
            amount_wan=float(opp.budget_amount_wan) if opp.budget_amount_wan is not None else None,
        )

    for proj in projects:
        _eval_candidate(
            entity_type="project",
            entity_id=proj.id,
            code=proj.project_code,
            name=proj.name,
            customer_name=proj.customer_name,
            industry=proj.industry,
            amount_wan=float(proj.amount_wan),
        )

    matches.sort(key=lambda x: x["match_score"], reverse=True)
    return matches[:3]


def _ensure_sc_ggzyjy_source(db: Session) -> DataSource:
    src = db.execute(
        select(DataSource).where(DataSource.name == SC_GGZYJY_SOURCE_NAME)
    ).scalar_one_or_none()
    if not src:
        src = DataSource(
            name=SC_GGZYJY_SOURCE_NAME,
            source_type="bidding",
            base_url=f"{SC_GGZYJY_BASE_URL}/jyxx/transactionInfo.html",
            region="绵阳",
            industry="公共资源交易",
            schedule_cron="30 7 * * *",
            rate_limit_rpm=30,
            respect_robots=True,
            compliance_status="approved",
            compliance_note="四川省公共资源交易信息网公开交易公告（免登录公开信息）",
            is_enabled=True,
            last_status="idle",
        )
        db.add(src)
        db.commit()
        db.refresh(src)
    return src


def _fetch_sc_list_page(
    *,
    pn: int,
    rn: int,
    start_time: str,
    end_time: str,
    keyword: str = "",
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
        "fields": "title" if keyword.strip() else "",
        "cnum": "",
        "sort": '{"ordernum":"0","webdate":"0"}',
        "ssort": "",
        "cl": 500,
        "terminal": "",
        "condition": [
            {
                "fieldName": "tradingsourcevalue",
                "equal": "S004",
                "notEqual": None,
                "equalList": None,
                "notEqualList": None,
            },
            {
                "fieldName": "categorynum",
                "equal": "002",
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
        "noWd": not bool(keyword.strip()),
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
    with urllib.request.urlopen(req, timeout=15, context=_ssl_context()) as resp:
        body = resp.read().decode("utf-8", errors="ignore")
    parsed = json.loads(body)
    result = parsed.get("result") or {}
    return int(result.get("totalcount") or 0), list(result.get("records") or [])


def _fetch_detail_html(detail_url: str) -> str:
    req = urllib.request.Request(
        detail_url,
        headers={
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Referer": f"{SC_GGZYJY_BASE_URL}/jyxx/transactionInfo.html",
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
        },
    )
    with urllib.request.urlopen(req, timeout=12, context=_ssl_context()) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def _parse_datetime(dt_str: str) -> datetime | None:
    if not dt_str:
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(dt_str.strip()[:19], fmt)
        except ValueError:
            continue
    return None


def run_sc_ggzyjy_crawl_task(
    db: Session,
    *,
    trigger_mode: str = "manual",
    user: AuthUser | None = None,
    days_back: int = 30,
    max_items: int = 12,
    keyword: str = "",
) -> SystemTaskRun:
    """
    定时/手动采集四川省公共资源交易信息网（绵阳 S004）：
    1. 拉取交易信息列表
    2. 逐个访问项目详情页并抽取关键字段
    3. 入库 raw_document + policy_signal
    4. 与系统内已录入商机/项目进行比对并标记命中结果
    """
    actor = user.username if user else "system_bot"
    started = datetime.utcnow()
    source = _ensure_sc_ggzyjy_source(db)

    task = SystemTaskRun(
        task_type="sc_ggzyjy_crawl",
        trigger_mode=trigger_mode,
        triggered_by=actor,
        status="running",
        started_at=started,
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    now_local = datetime.now()
    start_dt = now_local - timedelta(days=max(1, days_back))
    start_str = start_dt.strftime("%Y-%m-%d 00:00:00")
    end_str = now_local.strftime("%Y-%m-%d 23:59:59")

    opportunities = db.execute(
        select(Opportunity).where(Opportunity.is_deleted == False)  # noqa: E712
    ).scalars().all()
    projects = db.execute(
        select(DictProject).where(DictProject.is_deleted == False)  # noqa: E712
    ).scalars().all()

    total_remote = 0
    fetched = 0
    new_count = 0
    updated_count = 0
    detail_errors = 0
    matched_count = 0
    matched_samples: list[dict[str, Any]] = []

    try:
        pn = 0
        page_size = min(12, max_items)
        records: list[dict[str, Any]] = []
        while len(records) < max_items:
            total_remote, batch = _fetch_sc_list_page(
                pn=pn,
                rn=page_size,
                start_time=start_str,
                end_time=end_str,
                keyword=keyword,
            )
            if not batch:
                break
            records.extend(batch)
            pn += len(batch)
            if pn >= total_remote:
                break
        records = records[:max_items]
        fetched = len(records)

        for rec in records:
            link = str(rec.get("linkurl") or "").strip()
            if not link:
                continue
            detail_url = link if link.startswith("http") else f"{SC_GGZYJY_BASE_URL}{link}"
            url_hash = hashlib.sha256(detail_url.encode("utf-8")).hexdigest()

            existing_doc = db.execute(
                select(RawDocument).where(RawDocument.url_hash == url_hash)
            ).scalar_one_or_none()

            if existing_doc and existing_doc.cleaned_text:
                cleaned_text = existing_doc.cleaned_text
                extracted = (existing_doc.metadata_json or {}).get("extracted") or extract_key_info(
                    rec, cleaned_text
                )
            else:
                raw_html = ""
                try:
                    raw_html = _fetch_detail_html(detail_url)
                    cleaned_text = _html_to_text(raw_html)
                    time.sleep(0.12)
                except Exception:
                    detail_errors += 1
                    cleaned_text = str(rec.get("content") or "")
                extracted = extract_key_info(rec, cleaned_text)

            matches = compare_item_with_opportunities(
                extracted, cleaned_text, opportunities, projects
            )
            if matches:
                matched_count += 1
                if len(matched_samples) < 8:
                    matched_samples.append(
                        {
                            "title": extracted["title"],
                            "detail_url": detail_url,
                            "top_match": matches[0],
                        }
                    )

            meta_payload = {
                "extracted": extracted,
                "matched_opportunities": matches,
                "source_record_id": rec.get("id"),
                "categorynum": rec.get("categorynum"),
                "tradingsourcevalue": rec.get("tradingsourcevalue"),
                "webdate": rec.get("webdate"),
            }
            content_hash = hashlib.sha256(cleaned_text.encode("utf-8")).hexdigest()
            pub_dt = _parse_datetime(extracted.get("webdate") or "")

            if existing_doc:
                existing_doc.metadata_json = meta_payload
                existing_doc.region = extracted["region"]
                existing_doc.industry = extracted["industry"]
                existing_doc.department = extracted["buyer_name"] or extracted["trading_source"]
                existing_doc.parse_status = "parsed"
                raw_doc = existing_doc
                updated_count += 1
            else:
                raw_doc = RawDocument(
                    source_id=source.id,
                    source_type="bidding",
                    title=extracted["title"][:250] or "未命名公共资源交易公告",
                    source_url=detail_url[:500],
                    url_hash=url_hash,
                    content_hash=content_hash,
                    published_at=pub_dt,
                    collected_at=datetime.utcnow(),
                    region=extracted["region"][:60],
                    department=(extracted["buyer_name"] or extracted["trading_source"])[:120],
                    industry=extracted["industry"][:60],
                    raw_text=None,
                    cleaned_text=cleaned_text[:60000],
                    metadata_json=meta_payload,
                    parse_status="parsed",
                )
                db.add(raw_doc)
                db.flush()
                new_count += 1

            # 同步写入/更新 policy_signal，便于在项目详情与商机雷达展示
            sig = db.execute(
                select(PolicySignal).where(PolicySignal.raw_doc_id == raw_doc.id)
            ).scalar_one_or_none()
            tags = [extracted["announcement_type"], extracted["region"], extracted["industry"]]
            if matches:
                tags.append("已匹配商机")
            alert_level = (
                "high"
                if matches or extracted["region"] == "平武"
                else "normal"
            )
            if sig:
                sig.title = raw_doc.title
                sig.summary = extracted["summary"]
                sig.department = raw_doc.department
                sig.region = raw_doc.region
                sig.industry = raw_doc.industry
                sig.tags = tags
                sig.alert_level = alert_level
                sig.is_opportunity_candidate = bool(matches or extracted["industry"] != "工程建设")
            else:
                db.add(
                    PolicySignal(
                        raw_doc_id=raw_doc.id,
                        title=raw_doc.title,
                        signal_type="bidding",
                        source_name=extracted["trading_source"][:120],
                        source_url=raw_doc.source_url,
                        published_at=pub_dt,
                        collected_at=datetime.utcnow(),
                        region=raw_doc.region,
                        department=raw_doc.department,
                        industry=raw_doc.industry,
                        summary=extracted["summary"],
                        tags=tags,
                        alert_level=alert_level,
                        is_opportunity_candidate=bool(matches or extracted["industry"] != "工程建设"),
                    )
                )

        source.last_run_at = datetime.utcnow()
        source.last_status = "success"
        source.last_error = ""

        duration = round((datetime.utcnow() - started).total_seconds(), 2)
        summary = (
            f"四川公共资源交易网（绵阳 S004）采集完成：远程共 {total_remote} 条，"
            f"本次抓取 {fetched} 条（新增 {new_count} / 更新比对 {updated_count}），"
            f"命中系统商机/项目 {matched_count} 条，耗时 {duration}s。"
        )
        detail: dict[str, Any] = {
            "total_remote": total_remote,
            "fetched": fetched,
            "new_count": new_count,
            "updated_count": updated_count,
            "detail_errors": detail_errors,
            "matched_count": matched_count,
            "matched_samples": matched_samples,
            "days_back": days_back,
            "keyword": keyword,
            "duration_sec": duration,
        }
        task.status = "success"
        task.summary = summary
        task.detail_json = detail
        task.finished_at = datetime.utcnow()
        db.commit()
        db.refresh(task)

        write_audit_log(
            db,
            action="crawl_sc_ggzyjy",
            resource_type="system_task_run",
            resource_id=str(task.id),
            result="success",
            detail={"trigger_mode": trigger_mode, "summary": summary, "matched_count": matched_count},
            user=user,
            username=actor,
            role_code=",".join(user.role_codes) if user else "system_bot",
        )
        return task
    except Exception as exc:
        source.last_run_at = datetime.utcnow()
        source.last_status = "failed"
        source.last_error = str(exc)[:450]
        task.status = "failed"
        task.summary = f"四川公共资源交易网采集失败：{str(exc)[:300]}"
        task.detail_json = {"error": str(exc)}
        task.finished_at = datetime.utcnow()
        db.commit()
        db.refresh(task)
        return task


def rematch_all_sc_ggzyjy_items(db: Session) -> dict[str, Any]:
    """重新将已入库的四川公共资源交易项目与最新系统商机/项目执行全量比对"""
    source = _ensure_sc_ggzyjy_source(db)
    docs = db.execute(
        select(RawDocument)
        .where(RawDocument.source_id == source.id)
        .order_by(desc(RawDocument.id))
    ).scalars().all()
    opportunities = db.execute(
        select(Opportunity).where(Opportunity.is_deleted == False)  # noqa: E712
    ).scalars().all()
    projects = db.execute(
        select(DictProject).where(DictProject.is_deleted == False)  # noqa: E712
    ).scalars().all()

    matched = 0
    for doc in docs:
        meta = dict(doc.metadata_json or {})
        extracted = meta.get("extracted") or {"title": doc.title, "industry": doc.industry, "region": doc.region}
        matches = compare_item_with_opportunities(
            extracted, doc.cleaned_text or "", opportunities, projects
        )
        meta["matched_opportunities"] = matches
        doc.metadata_json = meta
        if matches:
            matched += 1
        sig = db.execute(
            select(PolicySignal).where(PolicySignal.raw_doc_id == doc.id)
        ).scalar_one_or_none()
        if sig:
            tags = [t for t in (sig.tags or []) if t != "已匹配商机"]
            if matches:
                tags.append("已匹配商机")
            sig.tags = tags
            sig.alert_level = "high" if matches or doc.region == "平武" else "normal"

    db.commit()
    return {"total_checked": len(docs), "matched_count": matched}
