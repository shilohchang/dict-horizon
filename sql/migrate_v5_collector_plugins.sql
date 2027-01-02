-- ============================================================================
-- DICT Horizon 增量迁移 v5：采集器插件配置与状态表（MySQL 5.7）
-- ============================================================================

CREATE TABLE IF NOT EXISTS `collector_plugin_config` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `plugin_id` VARCHAR(64) NOT NULL,
    `plugin_name` VARCHAR(128) NOT NULL DEFAULT '',
    `version` VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    `file_name` VARCHAR(191) NOT NULL DEFAULT '',
    `source_type` VARCHAR(32) NOT NULL DEFAULT 'bidding',
    `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
    `config_json` JSON NULL,
    `last_run_at` DATETIME NULL,
    `last_status` VARCHAR(32) NOT NULL DEFAULT 'idle',
    `last_summary` VARCHAR(500) NOT NULL DEFAULT '',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_collector_plugin_id` (`plugin_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
