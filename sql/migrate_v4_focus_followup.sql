-- ============================================================================
-- DICT 远见视界 (dict-horizon) V4 增量迁移脚本（MySQL 5.7 兼容）
-- 为客户(customer_org)、商机(opportunity)、项目(dict_project)增加重点跟进限时字段
-- ============================================================================

USE `dict_horizon`;

ALTER TABLE `customer_org`
  ADD COLUMN `focus_until` DATETIME NULL COMMENT '重点跟进截止时间（过期自动取消置顶）',
  ADD COLUMN `focus_days` INT NULL COMMENT '设置的重点跟进天数（2-8天，A级可至12天）',
  ADD KEY `idx_customer_focus` (`focus_until`);

ALTER TABLE `opportunity`
  ADD COLUMN `focus_until` DATETIME NULL COMMENT '重点跟进截止时间',
  ADD COLUMN `focus_days` INT NULL COMMENT '设置的重点跟进天数',
  ADD KEY `idx_opp_focus` (`focus_until`);

ALTER TABLE `dict_project`
  ADD COLUMN `focus_until` DATETIME NULL COMMENT '重点跟进截止时间',
  ADD COLUMN `focus_days` INT NULL COMMENT '设置的重点跟进天数',
  ADD KEY `idx_proj_focus` (`focus_until`);
