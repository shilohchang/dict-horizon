from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Integer, Numeric, String, Text, func
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )


class AIGeneratedAuditMixin:
    """所有 AI 生成类对象强制携带的溯源、模型与人工复核字段"""

    is_ai_draft: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    source_citations: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    generated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    model_provider: Mapped[str] = mapped_column(String(64), nullable=False, default="demo_mock")
    model_version: Mapped[str] = mapped_column(String(128), nullable=False, default="demo-rule-v1")
    review_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="pending_review"
    )
    reviewed_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    version_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class SysOrg(TimestampMixin, Base):
    __tablename__ = "sys_org"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    parent_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    org_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    org_name: Mapped[str] = mapped_column(String(128), nullable=False)
    org_level: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")


class SysRole(TimestampMixin, Base):
    __tablename__ = "sys_role"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    role_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    role_name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    data_scope: Mapped[str] = mapped_column(String(32), nullable=False, default="self")
    permissions: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)


class SysUser(TimestampMixin, Base):
    __tablename__ = "sys_user"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    org_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    email: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_system_account: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class SysUserRole(Base):
    __tablename__ = "sys_user_role"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    role_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class DataSource(TimestampMixin, Base):
    __tablename__ = "data_source"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    base_url: Mapped[str] = mapped_column(String(512), nullable=False)
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    schedule_cron: Mapped[str] = mapped_column(String(64), nullable=False, default="0 */6 * * *")
    rate_limit_rpm: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    respect_robots: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    compliance_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    compliance_note: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_status: Mapped[str] = mapped_column(String(32), nullable=False, default="idle")
    last_error: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class RawDocument(Base):
    __tablename__ = "raw_document"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    source_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    source_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    source_url: Mapped[str] = mapped_column(String(512), nullable=False)
    url_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    collected_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    department: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    raw_text: Mapped[str | None] = mapped_column(LONGTEXT, nullable=True)
    cleaned_text: Mapped[str | None] = mapped_column(LONGTEXT, nullable=True)
    metadata_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    parse_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class CustomerOrg(TimestampMixin, Base):
    __tablename__ = "customer_org"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    group_code: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    name: Mapped[str] = mapped_column(String(191), nullable=False, unique=True)
    org_type: Mapped[str] = mapped_column(String(32), nullable=False, default="government")
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    parent_dept: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    org_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    account_manager_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    tags: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    focus_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    focus_days: Mapped[int | None] = mapped_column(Integer, nullable=True)


class PolicySignal(Base):
    __tablename__ = "policy_signal"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    raw_doc_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    signal_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    source_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    source_url: Mapped[str] = mapped_column(String(512), nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    collected_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    department: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    tags: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    alert_level: Mapped[str] = mapped_column(String(16), nullable=False, default="normal")
    is_opportunity_candidate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class Opportunity(TimestampMixin, Base):
    __tablename__ = "opportunity"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    opportunity_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    customer_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(191), nullable=False, default="")
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    source_type: Mapped[str] = mapped_column(String(32), nullable=False, default="bidding")
    source_url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    raw_doc_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    collected_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    budget_clue: Mapped[str] = mapped_column(String(191), nullable=False, default="")
    budget_amount_wan: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    time_window: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    related_policies: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    related_projects: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    competition_info: Mapped[str | None] = mapped_column(Text, nullable=True)
    tags: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    latest_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    latest_recommendation: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="P1")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="new")
    owner_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    merged_into_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    focus_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    focus_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class AssessmentRecord(AIGeneratedAuditMixin, TimestampMixin, Base):
    __tablename__ = "assessment_record"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    opportunity_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    recommendation: Mapped[str] = mapped_column(String(32), nullable=False)
    total_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0"))
    dimension_scores: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    risks: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    missing_info: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(4, 2), nullable=True)
    review_comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class ProposalDraft(AIGeneratedAuditMixin, TimestampMixin, Base):
    __tablename__ = "proposal_draft"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    opportunity_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    template_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    sections_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    cited_knowledge_ids: Mapped[list[int] | None] = mapped_column(JSON, nullable=True)
    draft_watermark: Mapped[str] = mapped_column(
        String(128), nullable=False, default="AI 辅助生成草稿，需人工审核"
    )
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class ApprovalDraft(AIGeneratedAuditMixin, TimestampMixin, Base):
    __tablename__ = "approval_draft"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    opportunity_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    proposal_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    assessment_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    template_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    doc_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    structured_fields: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    risk_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    draft_watermark: Mapped[str] = mapped_column(
        String(128), nullable=False, default="AI 辅助生成草稿，需人工审核，非正式公文"
    )
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class OpportunityFollowup(Base):
    __tablename__ = "opportunity_followup"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    opportunity_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    author_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    followup_type: Mapped[str] = mapped_column(String(32), nullable=False, default="note")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    attachments: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    next_action_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class KnowledgeItem(TimestampMixin, Base):
    __tablename__ = "knowledge_item"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(191), nullable=False, index=True)
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    tags: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    content: Mapped[str] = mapped_column(LONGTEXT, nullable=False)
    source_ref: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    version_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="published")
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class TemplateItem(TimestampMixin, Base):
    __tablename__ = "template_item"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    template_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    template_code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    schema_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    content: Mapped[str | None] = mapped_column(LONGTEXT, nullable=True)
    version_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class SensitiveWord(TimestampMixin, Base):
    __tablename__ = "sensitive_word"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    word: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False, default="compliance")
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="block")
    replacement_hint: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class SystemTaskRun(Base):
    __tablename__ = "system_task_run"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    task_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    trigger_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="scheduled")
    triggered_by: Mapped[str] = mapped_column(String(64), nullable=False, default="system_bot")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="running")
    summary: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    detail_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    request_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, default="anonymous")
    role_code: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    resource_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    result: Mapped[str] = mapped_column(String(16), nullable=False, default="success")
    client_ip: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    detail_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class CustomerContact(TimestampMixin, Base):
    __tablename__ = "customer_contact"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    customer_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    tier_13n: Mapped[str] = mapped_column(String(8), nullable=False, default="N")
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    department: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    phone: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    role_in_decision: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    relationship_level: Mapped[str] = mapped_column(String(32), nullable=False, default="medium")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class CustomerFollowup(Base):
    __tablename__ = "customer_followup"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    customer_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    author_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    author_name: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    contact_name: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    followup_type: Mapped[str] = mapped_column(String(32), nullable=False, default="visit")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    next_plan: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    followed_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class DictProject(TimestampMixin, Base):
    __tablename__ = "dict_project"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    project_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    unique_project_inst_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    customer_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    customer_name: Mapped[str] = mapped_column(String(191), nullable=False, default="")
    opportunity_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    org_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    industry: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    amount_wan: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=Decimal("0"))
    contract_amount_wan: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    stage: Mapped[str] = mapped_column(String(32), nullable=False, default="lead")
    health_status: Mapped[str] = mapped_column(String(16), nullable=False, default="green")
    health_reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    bid_outcome: Mapped[str] = mapped_column(String(32), nullable=False, default="in_progress")
    competitor_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    outcome_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revenue_month: Mapped[str] = mapped_column(String(7), nullable=False, default="")
    owner_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    owner_name: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    solution_manager_name: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    last_followup_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    dict4_list_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    dict4_title_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    dict4_process_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    dict4_nodes_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    dict4_synced_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    focus_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    focus_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ProjectWeeklyUpdate(Base):
    __tablename__ = "project_weekly_update"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    week_label: Mapped[str] = mapped_column(String(32), nullable=False)
    progress_summary: Mapped[str] = mapped_column(Text, nullable=False)
    next_week_plan: Mapped[str | None] = mapped_column(Text, nullable=True)
    risks_or_blockers: Mapped[str | None] = mapped_column(Text, nullable=True)
    health_snapshot: Mapped[str] = mapped_column(String(16), nullable=False, default="green")
    author_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    author_name: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class CityScoringPolicy(TimestampMixin, Base):
    __tablename__ = "city_scoring_policy"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    policy_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    policy_name: Mapped[str] = mapped_column(String(128), nullable=False)
    count_share_weight: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.40"))
    amount_share_weight: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.60"))
    target_count_share: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.50"))
    target_amount_share: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.55"))
    exclude_ignored: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    base_score: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False, default=Decimal("100.00"))
    bonus_cap: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False, default=Decimal("120.00"))
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class McpServerConfig(TimestampMixin, Base):
    __tablename__ = "mcp_server_config"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    server_code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    transport: Mapped[str] = mapped_column(String(32), nullable=False, default="streamable_http")
    endpoint_url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    auth_type: Mapped[str] = mapped_column(String(32), nullable=False, default="none")
    description: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    capabilities_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    health_status: Mapped[str] = mapped_column(String(32), nullable=False, default="unknown")
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class CollectorPluginConfig(TimestampMixin, Base):
    __tablename__ = "collector_plugin_config"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    plugin_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    plugin_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    version: Mapped[str] = mapped_column(String(32), nullable=False, default="1.0.0")
    file_name: Mapped[str] = mapped_column(String(191), nullable=False, default="")
    source_type: Mapped[str] = mapped_column(String(32), nullable=False, default="bidding")
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    config_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_status: Mapped[str] = mapped_column(String(32), nullable=False, default="idle")
    last_summary: Mapped[str] = mapped_column(String(500), nullable=False, default="")


class UserRiskProfile(TimestampMixin, Base):
    __tablename__ = "user_risk_profile"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False, unique=True)
    risk_score: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active", index=True)
    ban_reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    banned_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_login_ip: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    last_login_region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    last_login_isp: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    last_device_fp: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    known_ips_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    known_devices_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)


class RiskEvent(Base):
    __tablename__ = "risk_event"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    rule_code: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    rule_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="high")
    score_delta: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score_after: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    action_taken: Mapped[str] = mapped_column(String(32), nullable=False, default="deduct")
    client_ip: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    device_fp: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    ip_region: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    isp: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    user_agent: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    detail_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class BannedFingerprint(Base):
    __tablename__ = "banned_fingerprint"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    fp_type: Mapped[str] = mapped_column(String(16), nullable=False)
    fp_value: Mapped[str] = mapped_column(String(128), nullable=False)
    source_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    source_username: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    reason: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class UserAuthBinding(TimestampMixin, Base):
    __tablename__ = "user_auth_binding"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False, unique=True)
    phone: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    wechat_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    passkey_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    passkey_label: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    password_configured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    must_bind_auth_method: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ActivationCode(Base):
    __tablename__ = "activation_code"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    is_used: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )


class UserPasskeyCredential(Base):
    __tablename__ = "user_passkey_credential"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    credential_id: Mapped[str] = mapped_column(String(191), nullable=False, unique=True)
    public_key_b64: Mapped[str] = mapped_column(Text, nullable=False)
    transports_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    device_label: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    sign_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now()
    )
