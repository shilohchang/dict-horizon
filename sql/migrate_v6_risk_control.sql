-- ============================================================================
-- DICT Horizon 增量迁移 v6：账号风控评分、异常事件与封禁设备/IP 关联表（MySQL 5.7）
-- ============================================================================

CREATE TABLE IF NOT EXISTS `user_risk_profile` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `risk_score` INT NOT NULL DEFAULT 100,
    `status` VARCHAR(32) NOT NULL DEFAULT 'active',
    `ban_reason` VARCHAR(255) NOT NULL DEFAULT '',
    `banned_at` DATETIME NULL,
    `last_login_ip` VARCHAR(64) NOT NULL DEFAULT '',
    `last_login_region` VARCHAR(64) NOT NULL DEFAULT '',
    `last_login_isp` VARCHAR(64) NOT NULL DEFAULT '',
    `last_device_fp` VARCHAR(128) NOT NULL DEFAULT '',
    `known_ips_json` JSON NULL,
    `known_devices_json` JSON NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_user_risk_profile_user_id` (`user_id`),
    KEY `idx_user_risk_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `risk_event` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NULL,
    `username` VARCHAR(64) NOT NULL DEFAULT '',
    `rule_code` VARCHAR(64) NOT NULL,
    `rule_name` VARCHAR(128) NOT NULL DEFAULT '',
    `severity` VARCHAR(16) NOT NULL DEFAULT 'high',
    `score_delta` INT NOT NULL DEFAULT 0,
    `score_after` INT NOT NULL DEFAULT 100,
    `action_taken` VARCHAR(32) NOT NULL DEFAULT 'deduct',
    `client_ip` VARCHAR(64) NOT NULL DEFAULT '',
    `device_fp` VARCHAR(128) NOT NULL DEFAULT '',
    `ip_region` VARCHAR(64) NOT NULL DEFAULT '',
    `isp` VARCHAR(64) NOT NULL DEFAULT '',
    `user_agent` VARCHAR(255) NOT NULL DEFAULT '',
    `detail_json` JSON NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_risk_event_user_id` (`user_id`),
    KEY `idx_risk_event_rule_code` (`rule_code`),
    KEY `idx_risk_event_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `banned_fingerprint` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `fp_type` VARCHAR(16) NOT NULL,
    `fp_value` VARCHAR(128) NOT NULL,
    `source_user_id` BIGINT NULL,
    `source_username` VARCHAR(64) NOT NULL DEFAULT '',
    `reason` VARCHAR(255) NOT NULL DEFAULT '',
    `is_active` TINYINT(1) NOT NULL DEFAULT 1,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_banned_fp_type_value` (`fp_type`, `fp_value`),
    KEY `idx_banned_fp_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
