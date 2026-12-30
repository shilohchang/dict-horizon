-- ============================================================================
-- DICT 远见视界 (dict-horizon) V2 增量迁移脚本（MySQL 5.7 兼容）
-- 新增:
--   1. 客户联系人 (13N 体系): customer_contact
--   2. 客户跟进记录: customer_followup
--   3. 项目管理主表（含健康度、阶段、中标/丢标/忽略、对手、收入归属月）: dict_project
--   4. 项目每周进展动态: project_weekly_update
--   5. 市公司份额评分口径配置: city_scoring_policy
--   6. MCP 服务器与接口扩展注册表: mcp_server_config
-- ============================================================================

USE `dict_horizon`;

-- 1. 客户联系人（13N 体系：1=一把手/主要决策人，3=核心分管/部门负责人，N=经办/技术对接人）
CREATE TABLE IF NOT EXISTS `customer_contact` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `customer_id` BIGINT NOT NULL,
  `tier_13n` VARCHAR(8) NOT NULL DEFAULT 'N' COMMENT '1/3/N 关键人层级',
  `name` VARCHAR(64) NOT NULL,
  `title` VARCHAR(128) NOT NULL DEFAULT '' COMMENT '职务',
  `department` VARCHAR(128) NOT NULL DEFAULT '' COMMENT '所属处室/部门',
  `phone` VARCHAR(64) NOT NULL DEFAULT '',
  `role_in_decision` VARCHAR(64) NOT NULL DEFAULT '' COMMENT '决策角色：决策人/影响者/技术把关/经办人',
  `relationship_level` VARCHAR(32) NOT NULL DEFAULT 'medium' COMMENT 'strong/medium/weak',
  `notes` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_contact_customer_tier` (`customer_id`, `tier_13n`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='客户13N关键联系人';

-- 2. 客户维度跟进记录
CREATE TABLE IF NOT EXISTS `customer_followup` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `customer_id` BIGINT NOT NULL,
  `author_id` BIGINT NULL,
  `author_name` VARCHAR(64) NOT NULL DEFAULT '',
  `contact_name` VARCHAR(64) NOT NULL DEFAULT '',
  `followup_type` VARCHAR(32) NOT NULL DEFAULT 'visit' COMMENT 'visit/call/meeting/briefing',
  `content` TEXT NOT NULL,
  `next_plan` VARCHAR(500) NOT NULL DEFAULT '',
  `followed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cust_followup_time` (`customer_id`, `followed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='客户跟进记录';

-- 3. 项目管理主表（含阶段、健康度、上次跟进时间、中标/丢标/忽略结果与收入统计口径）
CREATE TABLE IF NOT EXISTS `dict_project` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `project_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `customer_id` BIGINT NOT NULL,
  `customer_name` VARCHAR(191) NOT NULL DEFAULT '',
  `opportunity_id` BIGINT NULL,
  `org_id` BIGINT NULL,
  `region` VARCHAR(64) NOT NULL DEFAULT '',
  `industry` VARCHAR(64) NOT NULL DEFAULT '',
  `amount_wan` DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '项目商机金额（万元）',
  `contract_amount_wan` DECIMAL(14,2) NULL COMMENT '中标/签约金额（万元）',
  `stage` VARCHAR(32) NOT NULL DEFAULT 'lead' COMMENT 'lead/clarify/proposal/approval/bidding/delivery/closed',
  `health_status` VARCHAR(16) NOT NULL DEFAULT 'green' COMMENT 'green/yellow/red',
  `health_reason` VARCHAR(255) NOT NULL DEFAULT '',
  `bid_outcome` VARCHAR(32) NOT NULL DEFAULT 'in_progress' COMMENT 'in_progress/won/lost_competitor/ignored',
  `competitor_name` VARCHAR(128) NOT NULL DEFAULT '' COMMENT '丢标时中标的其他运营商名称',
  `outcome_date` DATETIME NULL COMMENT '定标/结案日期（用于月/季/年收入与份额统计）',
  `revenue_month` VARCHAR(7) NOT NULL DEFAULT '' COMMENT '归属统计月份 YYYY-MM',
  `owner_id` BIGINT NULL,
  `owner_name` VARCHAR(64) NOT NULL DEFAULT '',
  `solution_manager_name` VARCHAR(64) NOT NULL DEFAULT '',
  `last_followup_at` DATETIME NULL,
  `is_deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_project_code` (`project_code`),
  KEY `idx_proj_customer` (`customer_id`),
  KEY `idx_proj_outcome_month` (`bid_outcome`, `revenue_month`),
  KEY `idx_proj_stage_health` (`stage`, `health_status`),
  KEY `idx_proj_region_industry` (`region`, `industry`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='DICT项目管理';

-- 4. 项目每周进展动态
CREATE TABLE IF NOT EXISTS `project_weekly_update` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `project_id` BIGINT NOT NULL,
  `week_label` VARCHAR(32) NOT NULL COMMENT '如 2026-W52',
  `progress_summary` TEXT NOT NULL COMMENT '本周进展动态',
  `next_week_plan` TEXT NULL COMMENT '下周推进计划',
  `risks_or_blockers` TEXT NULL COMMENT '当前风险与卡点',
  `health_snapshot` VARCHAR(16) NOT NULL DEFAULT 'green' COMMENT 'green/yellow/red',
  `author_id` BIGINT NULL,
  `author_name` VARCHAR(64) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_weekly_proj_time` (`project_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目每周进展动态';

-- 5. 市公司下发份额评分口径配置
CREATE TABLE IF NOT EXISTS `city_scoring_policy` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `policy_code` VARCHAR(64) NOT NULL,
  `policy_name` VARCHAR(128) NOT NULL,
  `count_share_weight` DECIMAL(5,2) NOT NULL DEFAULT 0.40 COMMENT '数量份额权重',
  `amount_share_weight` DECIMAL(5,2) NOT NULL DEFAULT 0.60 COMMENT '金额份额权重',
  `target_count_share` DECIMAL(5,2) NOT NULL DEFAULT 0.50 COMMENT '数量份额考核基准（如0.50即50%）',
  `target_amount_share` DECIMAL(5,2) NOT NULL DEFAULT 0.55 COMMENT '金额份额考核基准（如0.55即55%）',
  `exclude_ignored` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '计算份额分母时是否剔除“忽略”项目',
  `base_score` DECIMAL(6,2) NOT NULL DEFAULT 100.00 COMMENT '达标基准满分',
  `bonus_cap` DECIMAL(6,2) NOT NULL DEFAULT 120.00 COMMENT '超额封顶分',
  `description` VARCHAR(500) NOT NULL DEFAULT '',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_policy_code` (`policy_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='市公司份额评分口径配置';

-- 6. MCP 服务器与外部接口扩展注册表
CREATE TABLE IF NOT EXISTS `mcp_server_config` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(128) NOT NULL,
  `server_code` VARCHAR(64) NOT NULL,
  `transport` VARCHAR(32) NOT NULL DEFAULT 'streamable_http' COMMENT 'streamable_http/sse/stdio',
  `endpoint_url` VARCHAR(512) NOT NULL DEFAULT '' COMMENT 'HTTP/SSE地址或stdio命令',
  `auth_type` VARCHAR(32) NOT NULL DEFAULT 'none' COMMENT 'none/bearer/api_key',
  `description` VARCHAR(500) NOT NULL DEFAULT '',
  `capabilities_json` JSON NULL COMMENT '暴露的MCP工具清单',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `health_status` VARCHAR(32) NOT NULL DEFAULT 'unknown' COMMENT 'unknown/healthy/unhealthy',
  `last_checked_at` DATETIME NULL,
  `created_by` BIGINT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mcp_server_code` (`server_code`),
  KEY `idx_mcp_enabled` (`is_enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MCP服务器扩展配置';
