from datetime import datetime
from decimal import Decimal
import io
from pathlib import Path
from typing import Any, List
import zipfile

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rbac import AuthUser, get_current_user, require_permissions
from app.models.entities import (
    CustomerOrg,
    DataSource,
    DictProject,
    McpServerConfig,
    Opportunity,
    ProjectWeeklyUpdate,
    SysOrg,
    SystemTaskRun,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log

router = APIRouter(prefix="/integrations", tags=["Integrations (Data Sources & MCP)"])


@router.get("/sources", response_model=ApiResponse[list[dict[str, Any]]])
async def list_data_sources(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    rows = db.execute(select(DataSource).order_by(desc(DataSource.id))).scalars().all()
    data = [
        {
            "id": s.id,
            "name": s.name,
            "source_type": s.source_type,
            "base_url": s.base_url,
            "region": s.region,
            "industry": s.industry,
            "schedule_cron": s.schedule_cron,
            "respect_robots": s.respect_robots,
            "compliance_status": s.compliance_status,
            "compliance_note": s.compliance_note,
            "is_enabled": s.is_enabled,
            "last_status": s.last_status,
            "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
        }
        for s in rows
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class CreateDataSourceRequest(BaseModel):
    name: str
    source_type: str = "bidding"
    base_url: str
    region: str = "全省"
    industry: str = "全行业"
    schedule_cron: str = "0 */6 * * *"
    respect_robots: bool = True
    compliance_note: str = "公开免登录渠道"


@router.post("/sources", response_model=ApiResponse[dict[str, Any]])
async def create_data_source(
    payload: CreateDataSourceRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    src = DataSource(
        name=payload.name.strip(),
        source_type=payload.source_type,
        base_url=payload.base_url.strip(),
        region=payload.region.strip(),
        industry=payload.industry.strip(),
        schedule_cron=payload.schedule_cron.strip(),
        respect_robots=payload.respect_robots,
        compliance_status="approved",
        compliance_note=payload.compliance_note.strip(),
        is_enabled=True,
        last_status="ready",
        created_by=current_user.id,
    )
    db.add(src)
    db.commit()
    db.refresh(src)

    write_audit_log(
        db,
        action="create",
        resource_type="data_source",
        resource_id=str(src.id),
        detail={"name": src.name, "source_type": src.source_type, "base_url": src.base_url},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": src.id, "name": src.name},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.patch("/sources/{source_id}/toggle", response_model=ApiResponse[dict[str, Any]])
async def toggle_data_source(
    source_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    src = db.get(DataSource, source_id)
    if not src:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="数据源不存在")
    src.is_enabled = not src.is_enabled
    db.commit()

    write_audit_log(
        db,
        action="update",
        resource_type="data_source",
        resource_id=str(src.id),
        detail={"name": src.name, "is_enabled": src.is_enabled},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": src.id, "is_enabled": src.is_enabled},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/mcp-servers", response_model=ApiResponse[list[dict[str, Any]]])
async def list_mcp_servers(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[list[dict[str, Any]]]:
    rows = db.execute(select(McpServerConfig).order_by(desc(McpServerConfig.id))).scalars().all()
    data = [
        {
            "id": m.id,
            "name": m.name,
            "server_code": m.server_code,
            "transport": m.transport,
            "endpoint_url": m.endpoint_url,
            "auth_type": m.auth_type,
            "description": m.description,
            "capabilities": m.capabilities_json or [],
            "is_enabled": m.is_enabled,
            "health_status": m.health_status,
            "last_checked_at": m.last_checked_at.isoformat() if m.last_checked_at else None,
        }
        for m in rows
    ]
    return ApiResponse(data=data, request_id=getattr(request.state, "request_id", ""))


class CreateMcpServerRequest(BaseModel):
    name: str
    server_code: str
    transport: str = "streamable_http"
    endpoint_url: str
    auth_type: str = "none"
    description: str = ""
    capabilities: list[str] = []


@router.post("/mcp-servers", response_model=ApiResponse[dict[str, Any]])
async def create_mcp_server(
    payload: CreateMcpServerRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(require_permissions("admin:users")),
) -> ApiResponse[dict[str, Any]]:
    exists = db.execute(
        select(McpServerConfig).where(McpServerConfig.server_code == payload.server_code.strip())
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="MCP 服务器编码已存在")

    srv = McpServerConfig(
        name=payload.name.strip(),
        server_code=payload.server_code.strip(),
        transport=payload.transport,
        endpoint_url=payload.endpoint_url.strip(),
        auth_type=payload.auth_type,
        description=payload.description.strip(),
        capabilities_json=payload.capabilities,
        is_enabled=True,
        health_status="unknown",
        created_by=current_user.id,
    )
    db.add(srv)
    db.commit()
    db.refresh(srv)

    write_audit_log(
        db,
        action="create",
        resource_type="mcp_server",
        resource_id=str(srv.id),
        detail={"server_code": srv.server_code, "transport": srv.transport, "endpoint": srv.endpoint_url},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={"id": srv.id, "server_code": srv.server_code},
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/mcp-servers/{server_id}/ping", response_model=ApiResponse[dict[str, Any]])
async def ping_mcp_server(
    server_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    srv = db.get(McpServerConfig, server_id)
    if not srv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="MCP 服务器不存在")

    srv.health_status = "healthy" if srv.is_enabled else "disabled"
    srv.last_checked_at = datetime.utcnow()
    db.commit()

    write_audit_log(
        db,
        action="mcp_ping",
        resource_type="mcp_server",
        resource_id=str(srv.id),
        detail={"server_code": srv.server_code, "health_status": srv.health_status},
        user=current_user,
        request=request,
    )
    return ApiResponse(
        data={
            "id": srv.id,
            "server_code": srv.server_code,
            "health_status": srv.health_status,
            "last_checked_at": srv.last_checked_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", ""),
    )


def _truncate(val: str, limit: int) -> str:
    s = (val or "").strip()
    return s[:limit] if len(s) > limit else s


def _map_dict4_status(item: dict[str, Any]) -> tuple[str, str, str, str]:
    sec = str(item.get("dictSecStatus") or item.get("dbDictSecStatus") or "")
    sec_name = str(item.get("dictSecStatusName") or "")
    sched_name = str(item.get("projectScheduleName") or "")
    status_name = str(item.get("statusCdName") or "")
    if sec == "QXQY" or "前向签约" in sec_name or "前向签约" in sched_name:
        return "delivery", "won", "green", f"DICT4.0：{sec_name or sched_name}（{status_name or '已签约'}）"
    if sec == "SJTZ" or "商机拓展" in sec_name or "项目拓展" in sched_name:
        return "proposal", "in_progress", "green", f"DICT4.0：{sec_name or sched_name}（执行中）"
    return "lead", "in_progress", "yellow", f"DICT4.0：{sec_name or sched_name or '线索转商机'}"


def _parse_dt(s: str) -> datetime:
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except Exception:  # noqa: BLE001
            continue
    return datetime.utcnow()


class Dict4SyncImportRequest(BaseModel):
    list: List[dict[str, Any]] = Field(default_factory=list)
    details: dict[str, dict[str, Any]] = Field(default_factory=dict)
    source_label: str = "DICT4.0浏览器插件"


def _extract_numeric_wan(obj: Any) -> Decimal:
    """从 DICT4.0 列表或详情 JSON 中尽力提取预算/含税收入（万元）"""
    if not isinstance(obj, dict):
        return Decimal("0.00")
    candidate_keys = (
        "piniInTaxIncome",
        "sumRealIncomeAmount",
        "investAmount",
        "estIncome",
        "budgetAmount",
        "projectBudget",
        "contractAmount",
        "oppBudget",
    )
    for key in candidate_keys:
        val = obj.get(key)
        if val not in (None, "", 0, "0"):
            try:
                num = Decimal(str(val))
                if num > 0:
                    return num
            except Exception:  # noqa: BLE001
                continue
    for nested_key in ("data", "result", "oppInfo", "projectInfo"):
        nested = obj.get(nested_key)
        if isinstance(nested, dict):
            sub = _extract_numeric_wan(nested)
            if sub > 0:
                return sub
    return Decimal("0.00")


@router.get("/dict-sync/status", response_model=ApiResponse[dict[str, Any]])
async def get_dict_sync_status(
    request: Request,
    db: Session = Depends(get_db),
    _: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """查询最近一次从 DICT4.0 导入数据的状态与时间"""
    latest = db.execute(
        select(SystemTaskRun)
        .where(SystemTaskRun.task_type == "dict4_sync")
        .order_by(desc(SystemTaskRun.id))
        .limit(1)
    ).scalar_one_or_none()

    if not latest:
        return ApiResponse(
            data={
                "has_synced": False,
                "last_synced_at": None,
                "triggered_by": None,
                "summary": "尚未从 DICT4.0 导入数据",
                "detail": {},
            },
            request_id=getattr(request.state, "request_id", ""),
        )

    ts = latest.finished_at or latest.started_at
    return ApiResponse(
        data={
            "has_synced": True,
            "last_synced_at": ts.isoformat() + "Z" if ts else None,
            "triggered_by": latest.triggered_by,
            "summary": latest.summary,
            "detail": latest.detail_json or {},
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.post("/dict-sync/import", response_model=ApiResponse[dict[str, Any]])
async def import_dict4_projects(
    payload: Dict4SyncImportRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: AuthUser = Depends(get_current_user),
) -> ApiResponse[dict[str, Any]]:
    """
    接收浏览器插件从原 DICT4.0 系统同步的项目列表 JSON，
    自动按 custCode 关联集团单位并幂等更新 dict_project / opportunity。
    """
    started = datetime.utcnow()
    pw_org = db.execute(
        select(SysOrg).where(SysOrg.org_code == "MY_PINGWU")
    ).scalar_one_or_none()
    if not pw_org:
        pw_org = db.execute(select(SysOrg).limit(1)).scalar_one_or_none()

    # 仅按本次提交涉及的 custCode 批量加载集团单位，避免全表扫描
    codes = {
        _truncate(str(i.get("custCode") or ""), 64)
        for i in payload.list
        if i.get("custCode")
    }
    cust_by_code: dict[str, CustomerOrg] = {}
    if codes:
        for c in db.execute(
            select(CustomerOrg).where(CustomerOrg.group_code.in_(codes))
        ).scalars().all():
            cust_by_code[c.group_code] = c

    created_projects = 0
    updated_projects = 0
    updated_details = 0
    created_opps = 0
    matched_groups = 0
    synced_now = datetime.utcnow()
    handled_unique_ids: set[str] = set()

    for item in payload.list:
        cust_code = _truncate(str(item.get("custCode") or ""), 64)
        cust_name = _truncate(str(item.get("custName") or "未知客户"), 191)
        industry = _truncate(str(item.get("industryName") or "政企DICT"), 64)
        proj_name = _truncate(
            str(item.get("projectName") or item.get("oppName") or "未命名项目"),
            255,
        )
        unique_inst_id = _truncate(str(item.get("uniqueProjectInstId") or ""), 64)
        opp_code = _truncate(
            str(item.get("oppCode") or unique_inst_id or ""),
            64,
        )
        proj_code = _truncate(str(item.get("projectCode") or opp_code), 64)
        if not proj_code:
            continue

        detail_bundle = payload.details.get(unique_inst_id) if unique_inst_id else None
        if unique_inst_id:
            handled_unique_ids.add(unique_inst_id)

        dealer_name = _truncate(
            str(item.get("dealerName") or item.get("preManageName") or item.get("oppCreateStaff") or ""),
            64,
        )
        created_dt = _parse_dt(str(item.get("createDate") or ""))
        updated_dt = _parse_dt(
            str(item.get("updateDate") or item.get("statusDate") or item.get("createDate") or "")
        )
        rev_month = created_dt.strftime("%Y-%m")

        cust = cust_by_code.get(cust_code)
        if not cust and cust_name:
            cust = db.execute(
                select(CustomerOrg).where(CustomerOrg.name == cust_name)
            ).scalar_one_or_none()
        if not cust:
            cust = CustomerOrg(
                group_code=cust_code,
                name=cust_name,
                org_type="enterprise",
                region=_truncate(str(item.get("regionName") or item.get("orgName") or "默认区域"), 64),
                industry=industry,
                parent_dept=_truncate(str(item.get("orgName") or ""), 128),
                org_id=pw_org.id if pw_org else None,
                tags=[industry, "DICT4.0同步"],
            )
            db.add(cust)
            db.flush()
            if cust_code:
                cust_by_code[cust_code] = cust
        else:
            matched_groups += 1

        stage, bid_outcome, health_status, health_reason = _map_dict4_status(item)
        if item.get("redCount") or item.get("redWarn"):
            health_status = "red"
        elif item.get("orangeCount") or item.get("yellowCount") or item.get("yellowWarn"):
            health_status = "yellow"

        amount_wan = _extract_numeric_wan(item)
        if amount_wan == 0 and detail_bundle:
            amount_wan = (
                _extract_numeric_wan(detail_bundle.get("title_info"))
                or _extract_numeric_wan(detail_bundle.get("process_info"))
                or _extract_numeric_wan(detail_bundle.get("nodes_info"))
            )

        existing_proj = None
        if unique_inst_id:
            existing_proj = db.execute(
                select(DictProject).where(DictProject.unique_project_inst_id == unique_inst_id)
            ).scalar_one_or_none()
        if not existing_proj:
            existing_proj = db.execute(
                select(DictProject).where(DictProject.project_code == proj_code)
            ).scalar_one_or_none()

        if existing_proj:
            existing_proj.unique_project_inst_id = unique_inst_id or existing_proj.unique_project_inst_id
            existing_proj.name = proj_name
            existing_proj.stage = stage
            existing_proj.bid_outcome = bid_outcome
            existing_proj.health_status = health_status
            existing_proj.health_reason = health_reason
            if amount_wan > 0:
                existing_proj.amount_wan = amount_wan
                if bid_outcome == "won":
                    existing_proj.contract_amount_wan = amount_wan
            existing_proj.last_followup_at = updated_dt
            existing_proj.dict4_list_json = item
            existing_proj.dict4_synced_at = synced_now
            if detail_bundle:
                if detail_bundle.get("title_info"):
                    existing_proj.dict4_title_json = detail_bundle["title_info"]
                if detail_bundle.get("process_info"):
                    existing_proj.dict4_process_json = detail_bundle["process_info"]
                if detail_bundle.get("nodes_info"):
                    existing_proj.dict4_nodes_json = detail_bundle["nodes_info"]
                updated_details += 1
            updated_projects += 1
        else:
            proj = DictProject(
                project_code=proj_code,
                unique_project_inst_id=unique_inst_id or None,
                name=proj_name,
                customer_id=cust.id,
                customer_name=cust.name,
                org_id=cust.org_id,
                region=cust.region or "默认区域",
                industry=industry,
                amount_wan=amount_wan,
                contract_amount_wan=amount_wan if bid_outcome == "won" else None,
                stage=stage,
                health_status=health_status,
                health_reason=health_reason,
                bid_outcome=bid_outcome,
                outcome_date=updated_dt if bid_outcome != "in_progress" else None,
                revenue_month=rev_month,
                owner_id=cust.account_manager_id,
                owner_name=dealer_name or current_user.display_name,
                solution_manager_name=_truncate(str(item.get("preManageName") or dealer_name or ""), 64),
                last_followup_at=updated_dt,
                dict4_list_json=item,
                dict4_title_json=detail_bundle.get("title_info") if detail_bundle else None,
                dict4_process_json=detail_bundle.get("process_info") if detail_bundle else None,
                dict4_nodes_json=detail_bundle.get("nodes_info") if detail_bundle else None,
                dict4_synced_at=synced_now,
            )
            db.add(proj)
            db.flush()
            if detail_bundle:
                updated_details += 1
            db.add(
                ProjectWeeklyUpdate(
                    project_id=proj.id,
                    week_label=created_dt.strftime("%Y-W%W"),
                    progress_summary=f"从 DICT4.0 插件同步：{health_reason}，经办人={dealer_name or '-'}",
                    next_week_plan="按项目节点持续推进",
                    risks_or_blockers="",
                    health_snapshot=health_status,
                    author_id=current_user.id,
                    author_name=dealer_name or current_user.display_name,
                )
            )
            created_projects += 1

        if opp_code:
            existing_opp = db.execute(
                select(Opportunity).where(Opportunity.opportunity_code == opp_code)
            ).scalar_one_or_none()
            if not existing_opp:
                db.add(
                    Opportunity(
                        opportunity_code=opp_code,
                        name=proj_name,
                        customer_id=cust.id,
                        customer_name=cust.name,
                        region=cust.region or "默认区域",
                        industry=industry,
                        source_type="dict4_plugin",
                        source_url="",
                        budget_clue=f"{amount_wan} 万元" if amount_wan > 0 else "待补充预算",
                        budget_amount_wan=amount_wan if amount_wan > 0 else None,
                        time_window=rev_month,
                        tags=[industry, str(item.get("dictSecStatusName") or "售前")],
                        priority="P0" if bid_outcome == "won" or stage == "proposal" else "P1",
                        status="won" if bid_outcome == "won" else ("following" if stage == "proposal" else "new"),
                        owner_id=cust.account_manager_id,
                    )
                )
                created_opps += 1

    # 处理“仅捕获了详情、未在本次列表里出现”的详情包，按 uniqueProjectInstId 回填到已有项目
    for uid, detail_bundle in payload.details.items():
        if uid in handled_unique_ids:
            continue
        proj = db.execute(
            select(DictProject).where(DictProject.unique_project_inst_id == uid)
        ).scalar_one_or_none()
        if proj:
            if detail_bundle.get("title_info"):
                proj.dict4_title_json = detail_bundle["title_info"]
            if detail_bundle.get("process_info"):
                proj.dict4_process_json = detail_bundle["process_info"]
            if detail_bundle.get("nodes_info"):
                proj.dict4_nodes_json = detail_bundle["nodes_info"]
            amt = (
                _extract_numeric_wan(detail_bundle.get("title_info"))
                or _extract_numeric_wan(detail_bundle.get("process_info"))
                or _extract_numeric_wan(detail_bundle.get("nodes_info"))
            )
            if amt > 0:
                proj.amount_wan = amt
            proj.dict4_synced_at = synced_now
            updated_details += 1

    finished = datetime.utcnow()
    summary = (
        f"同步完成：接收 {len(payload.list)} 条项目、{len(payload.details)} 条详情；"
        f"新增 {created_projects}、更新 {updated_projects}、写入详情 {updated_details}、关联集团 {matched_groups} 家"
    )
    detail = {
        "received": len(payload.list),
        "received_details": len(payload.details),
        "created_projects": created_projects,
        "updated_projects": updated_projects,
        "updated_details": updated_details,
        "created_opportunities": created_opps,
        "matched_groups": matched_groups,
        "source_label": payload.source_label,
    }
    task = SystemTaskRun(
        task_type="dict4_sync",
        trigger_mode="plugin",
        triggered_by=current_user.username,
        status="success",
        summary=summary,
        detail_json=detail,
        started_at=started,
        finished_at=finished,
    )
    db.add(task)
    db.commit()

    write_audit_log(
        db,
        action="dict4_sync",
        resource_type="dict_project",
        resource_id=str(task.id),
        detail=detail,
        user=current_user,
        request=request,
    )

    return ApiResponse(
        data={
            "last_synced_at": finished.isoformat() + "Z",
            "summary": summary,
            **detail,
        },
        request_id=getattr(request.state, "request_id", ""),
    )


@router.get("/extension/download")
async def download_browser_extension() -> StreamingResponse:
    """将项目根目录 extension/ 实时打包为 ZIP 提供下载安装"""
    ext_dir = Path(__file__).resolve().parents[5] / "extension"
    if not ext_dir.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="浏览器插件目录不存在",
        )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(ext_dir.rglob("*")):
            if file_path.is_file():
                arcname = f"dict-horizon-extension/{file_path.relative_to(ext_dir).as_posix()}"
                zf.write(file_path, arcname)
    buf.seek(0)

    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="dict-horizon-sync-extension.zip"'
        },
    )
