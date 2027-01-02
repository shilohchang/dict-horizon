from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.rbac import AuthUser
from app.models.entities import (
    ApprovalDraft,
    DataSource,
    Opportunity,
    ProposalDraft,
    SystemTaskRun,
)
from app.services.audit import write_audit_log
from app.services.compliance import scan_sensitive_text
from app.services.sc_ggzyjy_crawler import run_sc_ggzyjy_crawl_task


def run_auto_crawl_task(
    db: Session,
    *,
    trigger_mode: str = "manual",
    user: AuthUser | None = None,
) -> SystemTaskRun:
    """
    「系统」角色职责 1：自动爬取公开信息（执行四川省公共资源交易信息网绵阳 S004 采集与商机比对）
    """
    return run_sc_ggzyjy_crawl_task(
        db,
        trigger_mode=trigger_mode,
        user=user,
        days_back=30,
        max_items=12,
    )


def run_nightly_ai_audit_task(
    db: Session,
    *,
    trigger_mode: str = "manual",
    user: AuthUser | None = None,
) -> SystemTaskRun:
    """
    「系统」角色职责 2：夜间 AI 项目审计
    自动扫描在途商机与草稿的来源溯源完整性、敏感词合规风险及待复核风险项。
    """
    actor = user.username if user else "system_bot"
    task = SystemTaskRun(
        task_type="nightly_ai_audit",
        trigger_mode=trigger_mode,
        triggered_by=actor,
        status="running",
        started_at=datetime.utcnow(),
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    opportunities = db.execute(
        select(Opportunity).where(Opportunity.is_deleted == False)  # noqa: E712
    ).scalars().all()
    proposals = db.execute(select(ProposalDraft)).scalars().all()
    approvals = db.execute(select(ApprovalDraft)).scalars().all()

    findings: list[dict[str, Any]] = []
    for opp in opportunities:
        if not opp.source_url:
            findings.append(
                {
                    "severity": "high",
                    "target_type": "opportunity",
                    "target_id": opp.id,
                    "target_name": opp.name,
                    "issue": "缺失原始公开来源链接（违反来源可追溯红线）",
                }
            )
        scan = scan_sensitive_text(db, f"{opp.name} {opp.budget_clue} {opp.competition_info or ''}")
        if scan["match_count"] > 0:
            findings.append(
                {
                    "severity": "high" if scan["blocked"] else "medium",
                    "target_type": "opportunity",
                    "target_id": opp.id,
                    "target_name": opp.name,
                    "issue": f"命中 {scan['match_count']} 个合规敏感词",
                    "words": [m["word"] for m in scan["matches"]],
                }
            )
        if opp.latest_recommendation == "pending" and opp.priority == "P0":
            findings.append(
                {
                    "severity": "medium",
                    "target_type": "opportunity",
                    "target_id": opp.id,
                    "target_name": opp.name,
                    "issue": "P0 重点商机尚未完成可参与研判评分，建议提醒解方经理与统筹经理跟进",
                }
            )

    for prop in proposals:
        if prop.review_status == "pending_review":
            findings.append(
                {
                    "severity": "medium",
                    "target_type": "proposal_draft",
                    "target_id": prop.id,
                    "target_name": prop.title,
                    "issue": "AI 方案草稿尚处于待人工审核状态",
                }
            )

    for appr in approvals:
        if appr.review_status == "pending_review":
            findings.append(
                {
                    "severity": "medium",
                    "target_type": "approval_draft",
                    "target_id": appr.id,
                    "target_name": appr.title,
                    "issue": "AI 报批草稿尚处于待人工审核状态",
                }
            )

    summary = (
        f"夜间 AI 项目审计完成：共扫描 {len(opportunities)} 条商机、"
        f"{len(proposals)} 份方案草稿、{len(approvals)} 份报批草稿，发现 {len(findings)} 项风控/合规提醒。"
    )
    detail: dict[str, Any] = {
        "scanned_opportunities": len(opportunities),
        "scanned_proposals": len(proposals),
        "scanned_approvals": len(approvals),
        "finding_count": len(findings),
        "findings": findings,
        "audit_engine": "demo-rule-v1 (夜间合规风控巡检)",
    }

    task.status = "success"
    task.summary = summary
    task.detail_json = detail
    task.finished_at = datetime.utcnow()
    db.commit()
    db.refresh(task)

    write_audit_log(
        db,
        action="nightly_ai_audit",
        resource_type="system_task_run",
        resource_id=str(task.id),
        result="success",
        detail={"trigger_mode": trigger_mode, "summary": summary, "finding_count": len(findings)},
        user=user,
        username=actor,
        role_code=",".join(user.role_codes) if user else "system_bot",
    )
    return task
