-- ============================================================================
-- DICT 远见视界 (DICT Horizon / dict-horizon)
-- MySQL 5.7 核心建表与初始化脚本（阶段 1 完整版）
-- 兼容规范:
--   1. ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
--   2. 所有索引 VARCHAR 列长度 <= 191（适配 MySQL 5.7 767 字节索引上限）
--   3. JSON / TEXT / LONGTEXT 字段不设 DEFAULT 值
--   4. 时间列统一采用 DATETIME DEFAULT CURRENT_TIMESTAMP
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `dict_horizon`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `dict_horizon`;

-- 1. 组织架构（支持三级/四级管理层级）
CREATE TABLE IF NOT EXISTS `sys_org` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `parent_id` BIGINT NULL,
  `org_code` VARCHAR(64) NOT NULL,
  `org_name` VARCHAR(128) NOT NULL,
  `org_level` INT NOT NULL DEFAULT 3 COMMENT '管理层级：3=三级机构，4=四级机构',
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sys_org_code` (`org_code`),
  KEY `idx_sys_org_parent` (`parent_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='组织架构';

-- 2. 角色（6 类核心角色）
CREATE TABLE IF NOT EXISTS `sys_role` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `role_code` VARCHAR(64) NOT NULL,
  `role_name` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NOT NULL DEFAULT '',
  `data_scope` VARCHAR(32) NOT NULL DEFAULT 'self' COMMENT 'all/org_tree/own_group/system',
  `permissions` JSON NULL COMMENT '权限编码列表',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sys_role_code` (`role_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='系统角色';

-- 3. 用户
CREATE TABLE IF NOT EXISTS `sys_user` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `org_id` BIGINT NULL,
  `username` VARCHAR(64) NOT NULL,
  `display_name` VARCHAR(64) NOT NULL,
  `email` VARCHAR(128) NOT NULL DEFAULT '',
  `password_hash` VARCHAR(255) NOT NULL,
  `is_system_account` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否系统自动执行账号',
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `last_login_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sys_user_username` (`username`),
  KEY `idx_sys_user_org` (`org_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='系统用户';

-- 4. 用户角色关联
CREATE TABLE IF NOT EXISTS `sys_user_role` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL,
  `role_id` BIGINT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_role` (`user_id`, `role_id`),
  KEY `idx_role_id` (`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户角色关联';

-- 5. 公开信息数据源
CREATE TABLE IF NOT EXISTS `data_source` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(128) NOT NULL,
  `source_type` VARCHAR(32) NOT NULL COMMENT 'gov_open/policy/bidding/procurement/industry_news/dept_news',
  `base_url` VARCHAR(512) NOT NULL,
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `schedule_cron` VARCHAR(64) NOT NULL DEFAULT '0 */6 * * *',
  `rate_limit_rpm` INT NOT NULL DEFAULT 10,
  `respect_robots` TINYINT(1) NOT NULL DEFAULT 1,
  `compliance_status` VARCHAR(32) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected',
  `compliance_note` VARCHAR(500) NOT NULL DEFAULT '',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `last_run_at` DATETIME NULL,
  `last_status` VARCHAR(32) NOT NULL DEFAULT 'idle',
  `last_error` VARCHAR(500) NOT NULL DEFAULT '',
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ds_type_enabled` (`source_type`, `is_enabled`),
  KEY `idx_ds_compliance` (`compliance_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='公开信息数据源';

-- 6. 原始文档/公开信息
CREATE TABLE IF NOT EXISTS `raw_document` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `source_id` BIGINT NOT NULL,
  `source_type` VARCHAR(32) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `source_url` VARCHAR(512) NOT NULL,
  `url_hash` VARCHAR(64) NOT NULL COMMENT 'SHA-256 去重哈希',
  `content_hash` VARCHAR(64) NOT NULL COMMENT '正文内容去重哈希',
  `published_at` DATETIME NULL,
  `collected_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `department` VARCHAR(128) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `raw_text` LONGTEXT NULL,
  `cleaned_text` LONGTEXT NULL,
  `metadata_json` JSON NULL,
  `parse_status` VARCHAR(32) NOT NULL DEFAULT 'pending' COMMENT 'pending/parsed/duplicate/ignored',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_raw_doc_url_hash` (`url_hash`),
  KEY `idx_raw_doc_source` (`source_id`, `collected_at`),
  KEY `idx_raw_doc_content_hash` (`content_hash`),
  KEY `idx_raw_doc_status` (`parse_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='原始公开信息文档';

-- 7. 集团单位 / 客户部门（关联责任客户经理）
CREATE TABLE IF NOT EXISTS `customer_org` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `group_code` VARCHAR(64) NOT NULL DEFAULT '' COMMENT '集团单位编码',
  `name` VARCHAR(191) NOT NULL,
  `org_type` VARCHAR(32) NOT NULL DEFAULT 'government' COMMENT 'government/enterprise/institution',
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `parent_dept` VARCHAR(128) NOT NULL DEFAULT '',
  `org_id` BIGINT NULL COMMENT '归属运营商内部组织ID',
  `account_manager_id` BIGINT NULL COMMENT '责任客户经理用户ID（用于集团单位商机隔离）',
  `tags` JSON NULL,
  `notes` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customer_name` (`name`),
  KEY `idx_customer_region_industry` (`region`, `industry`),
  KEY `idx_customer_am` (`account_manager_id`),
  KEY `idx_customer_org` (`org_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='集团单位与客户部门';

-- 8. 政策与行业动态
CREATE TABLE IF NOT EXISTS `policy_signal` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `raw_doc_id` BIGINT NULL,
  `title` VARCHAR(255) NOT NULL,
  `signal_type` VARCHAR(32) NOT NULL COMMENT 'gov_open/policy/industry_news/dept_news/bidding_alert',
  `source_name` VARCHAR(128) NOT NULL DEFAULT '',
  `source_url` VARCHAR(512) NOT NULL,
  `published_at` DATETIME NULL,
  `collected_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `department` VARCHAR(128) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `summary` TEXT NULL,
  `tags` JSON NULL,
  `alert_level` VARCHAR(16) NOT NULL DEFAULT 'normal' COMMENT 'normal/medium/high',
  `is_opportunity_candidate` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_signal_type_time` (`signal_type`, `published_at`),
  KEY `idx_signal_region_industry` (`region`, `industry`),
  KEY `idx_signal_raw_doc` (`raw_doc_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='政务公开与行业动态';

-- 9. 商机主表
CREATE TABLE IF NOT EXISTS `opportunity` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `opportunity_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `customer_id` BIGINT NULL,
  `customer_name` VARCHAR(191) NOT NULL DEFAULT '',
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `source_type` VARCHAR(32) NOT NULL DEFAULT 'bidding',
  `source_url` VARCHAR(512) NOT NULL DEFAULT '',
  `raw_doc_id` BIGINT NULL,
  `collected_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `budget_clue` VARCHAR(191) NOT NULL DEFAULT '',
  `budget_amount_wan` DECIMAL(14,2) NULL COMMENT '估算预算（万元）',
  `time_window` VARCHAR(128) NOT NULL DEFAULT '',
  `related_policies` JSON NULL,
  `related_projects` JSON NULL,
  `competition_info` TEXT NULL,
  `tags` JSON NULL,
  `latest_score` DECIMAL(5,2) NULL,
  `latest_recommendation` VARCHAR(32) NOT NULL DEFAULT 'pending' COMMENT 'pending/recommend/cautious/not_recommend',
  `priority` VARCHAR(16) NOT NULL DEFAULT 'P1' COMMENT 'P0/P1/P2',
  `status` VARCHAR(32) NOT NULL DEFAULT 'new' COMMENT 'new/reviewing/following/proposal/approval/won/lost/closed',
  `owner_id` BIGINT NULL,
  `merged_into_id` BIGINT NULL COMMENT '去重合并目标商机ID',
  `is_deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_opp_code` (`opportunity_code`),
  KEY `idx_opp_status_priority` (`status`, `priority`),
  KEY `idx_opp_owner` (`owner_id`),
  KEY `idx_opp_region_industry` (`region`, `industry`),
  KEY `idx_opp_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='DICT商机库';

-- 10. 可参与研判评分记录
CREATE TABLE IF NOT EXISTS `assessment_record` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `opportunity_id` BIGINT NOT NULL,
  `recommendation` VARCHAR(32) NOT NULL COMMENT 'recommend/cautious/not_recommend',
  `total_score` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `dimension_scores` JSON NULL COMMENT '各维度得分、权重与理由',
  `summary` TEXT NULL,
  `risks` JSON NULL COMMENT '风险提示列表',
  `missing_info` JSON NULL COMMENT '待补充信息列表',
  `confidence` DECIMAL(4,2) NULL,
  `is_ai_draft` TINYINT(1) NOT NULL DEFAULT 1,
  `source_citations` JSON NULL,
  `generated_at` DATETIME NULL,
  `model_provider` VARCHAR(64) NOT NULL DEFAULT 'demo_mock',
  `model_version` VARCHAR(128) NOT NULL DEFAULT 'demo-rule-v1',
  `review_status` VARCHAR(32) NOT NULL DEFAULT 'pending_review' COMMENT 'pending_review/approved/rejected/revised',
  `review_comment` TEXT NULL,
  `reviewed_by` BIGINT NULL,
  `reviewed_at` DATETIME NULL,
  `version_no` INT NOT NULL DEFAULT 1,
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_assess_opp_ver` (`opportunity_id`, `version_no`),
  KEY `idx_assess_review` (`review_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='可参与研判评分记录';

-- 11. 方案/标书草稿
CREATE TABLE IF NOT EXISTS `proposal_draft` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `opportunity_id` BIGINT NOT NULL,
  `template_id` BIGINT NULL,
  `title` VARCHAR(255) NOT NULL,
  `sections_json` JSON NULL COMMENT '章节化方案内容',
  `cited_knowledge_ids` JSON NULL COMMENT '引用的能力库/案例库条目ID',
  `is_ai_draft` TINYINT(1) NOT NULL DEFAULT 1,
  `draft_watermark` VARCHAR(128) NOT NULL DEFAULT 'AI 辅助生成草稿，需人工审核',
  `source_citations` JSON NULL,
  `generated_at` DATETIME NULL,
  `model_provider` VARCHAR(64) NOT NULL DEFAULT 'demo_mock',
  `model_version` VARCHAR(128) NOT NULL DEFAULT 'demo-rule-v1',
  `review_status` VARCHAR(32) NOT NULL DEFAULT 'pending_review',
  `reviewed_by` BIGINT NULL,
  `reviewed_at` DATETIME NULL,
  `version_no` INT NOT NULL DEFAULT 1,
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_proposal_opp_ver` (`opportunity_id`, `version_no`),
  KEY `idx_proposal_review` (`review_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目方案与标书草稿';

-- 12. 报批材料与公司流程草稿
CREATE TABLE IF NOT EXISTS `approval_draft` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `opportunity_id` BIGINT NOT NULL,
  `proposal_id` BIGINT NULL,
  `assessment_id` BIGINT NULL,
  `template_id` BIGINT NULL,
  `doc_type` VARCHAR(32) NOT NULL COMMENT 'opportunity_report/project_initiation/approval_form',
  `title` VARCHAR(255) NOT NULL,
  `structured_fields` JSON NULL COMMENT '模板化结构字段（严禁包含正式公文编号）',
  `risk_summary` TEXT NULL,
  `is_ai_draft` TINYINT(1) NOT NULL DEFAULT 1,
  `draft_watermark` VARCHAR(128) NOT NULL DEFAULT 'AI 辅助生成草稿，需人工审核，非正式公文',
  `source_citations` JSON NULL,
  `generated_at` DATETIME NULL,
  `model_provider` VARCHAR(64) NOT NULL DEFAULT 'demo_mock',
  `model_version` VARCHAR(128) NOT NULL DEFAULT 'demo-rule-v1',
  `review_status` VARCHAR(32) NOT NULL DEFAULT 'pending_review',
  `reviewed_by` BIGINT NULL,
  `reviewed_at` DATETIME NULL,
  `version_no` INT NOT NULL DEFAULT 1,
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_approval_opp_ver` (`opportunity_id`, `version_no`),
  KEY `idx_approval_doc_type` (`doc_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='报批材料草稿';

-- 13. 商机任务与跟进记录
CREATE TABLE IF NOT EXISTS `opportunity_followup` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `opportunity_id` BIGINT NOT NULL,
  `author_id` BIGINT NULL,
  `followup_type` VARCHAR(32) NOT NULL DEFAULT 'note' COMMENT 'note/call/visit/milestone/attachment',
  `content` TEXT NOT NULL,
  `attachments` JSON NULL,
  `next_action_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_followup_opp_time` (`opportunity_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='商机任务与跟进记录';

-- 14. 知识库条目（能力库/案例库/规则库/敏感词库）
CREATE TABLE IF NOT EXISTS `knowledge_item` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `category` VARCHAR(32) NOT NULL COMMENT 'capability/case/scoring_rule/sensitive_word',
  `title` VARCHAR(191) NOT NULL,
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `tags` JSON NULL,
  `content` LONGTEXT NOT NULL,
  `source_ref` VARCHAR(255) NOT NULL DEFAULT '',
  `version_no` INT NOT NULL DEFAULT 1,
  `status` VARCHAR(32) NOT NULL DEFAULT 'published',
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_kb_category_status` (`category`, `status`),
  KEY `idx_kb_title` (`title`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='知识库条目';

-- 15. 模板库（方案模板/报批模板/提示词模板/评分权重模板）
CREATE TABLE IF NOT EXISTS `template_item` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `template_type` VARCHAR(32) NOT NULL COMMENT 'proposal/approval/prompt/scoring_weight',
  `template_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(128) NOT NULL,
  `schema_json` JSON NULL,
  `content` LONGTEXT NULL,
  `version_no` INT NOT NULL DEFAULT 1,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_template_code_ver` (`template_code`, `version_no`),
  KEY `idx_template_type` (`template_type`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='模板库';

-- 16. 敏感词与合规规则表
CREATE TABLE IF NOT EXISTS `sensitive_word` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `word` VARCHAR(128) NOT NULL,
  `category` VARCHAR(32) NOT NULL DEFAULT 'compliance' COMMENT 'compliance/privacy/commitment/official_doc',
  `severity` VARCHAR(16) NOT NULL DEFAULT 'block' COMMENT 'warn/block',
  `replacement_hint` VARCHAR(255) NOT NULL DEFAULT '',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sensitive_word` (`word`),
  KEY `idx_sw_enabled` (`is_enabled`, `severity`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='敏感词库';

-- 17. 系统自动化任务执行记录（自动爬取信息 / 夜间AI项目审计）
CREATE TABLE IF NOT EXISTS `system_task_run` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `task_type` VARCHAR(32) NOT NULL COMMENT 'auto_crawl/nightly_ai_audit',
  `trigger_mode` VARCHAR(32) NOT NULL DEFAULT 'scheduled' COMMENT 'scheduled/manual',
  `triggered_by` VARCHAR(64) NOT NULL DEFAULT 'system_bot',
  `status` VARCHAR(32) NOT NULL DEFAULT 'running' COMMENT 'running/success/failed',
  `summary` VARCHAR(500) NOT NULL DEFAULT '',
  `detail_json` JSON NULL,
  `started_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_task_type_time` (`task_type`, `started_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='系统自动化任务执行记录';

-- 18. 审计日志
CREATE TABLE IF NOT EXISTS `audit_log` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `request_id` VARCHAR(64) NOT NULL DEFAULT '',
  `user_id` BIGINT NULL,
  `username` VARCHAR(64) NOT NULL DEFAULT 'anonymous',
  `role_code` VARCHAR(64) NOT NULL DEFAULT '',
  `action` VARCHAR(64) NOT NULL COMMENT 'login/create/update/delete/assess/generate/review/export/crawl/nightly_ai_audit/compliance_check',
  `resource_type` VARCHAR(64) NOT NULL,
  `resource_id` VARCHAR(64) NOT NULL DEFAULT '',
  `result` VARCHAR(16) NOT NULL DEFAULT 'success',
  `client_ip` VARCHAR(64) NOT NULL DEFAULT '',
  `detail_json` JSON NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_user_time` (`user_id`, `created_at`),
  KEY `idx_audit_resource` (`resource_type`, `resource_id`),
  KEY `idx_audit_action_time` (`action`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='系统审计日志';
