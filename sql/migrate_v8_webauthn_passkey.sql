-- ============================================================================
-- DICT Horizon 增量迁移 v8：WebAuthn Passkey 凭证存储表（MySQL 5.7）
-- ============================================================================

CREATE TABLE IF NOT EXISTS `user_passkey_credential` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT NOT NULL,
    `credential_id` VARCHAR(191) NOT NULL,
    `public_key_b64` TEXT NOT NULL,
    `transports_json` JSON NULL,
    `device_label` VARCHAR(128) NOT NULL DEFAULT '',
    `sign_count` INT NOT NULL DEFAULT 0,
    `last_used_at` DATETIME NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_passkey_credential_id` (`credential_id`),
    KEY `idx_passkey_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
