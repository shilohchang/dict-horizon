-- ============================================================================
-- DICT Horizon 增量迁移 v7：一次性激活码与用户认证方式绑定表（MySQL 5.7）
-- ============================================================================

CREATE TABLE IF NOT EXISTS `user_auth_binding` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `phone` VARCHAR(32) NOT NULL DEFAULT '',
    `wechat_id` VARCHAR(64) NOT NULL DEFAULT '',
    `passkey_enabled` TINYINT(1) NOT NULL DEFAULT 0,
    `passkey_label` VARCHAR(128) NOT NULL DEFAULT '',
    `password_configured` TINYINT(1) NOT NULL DEFAULT 1,
    `must_bind_auth_method` TINYINT(1) NOT NULL DEFAULT 0,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_user_auth_binding_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `activation_code` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,
    `user_id` BIGINT NOT NULL,
    `username` VARCHAR(64) NOT NULL DEFAULT '',
    `is_used` TINYINT(1) NOT NULL DEFAULT 0,
    `used_at` DATETIME NULL,
    `expires_at` DATETIME NULL,
    `created_by` VARCHAR(64) NOT NULL DEFAULT '',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_activation_code_code` (`code`),
    KEY `idx_activation_code_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
