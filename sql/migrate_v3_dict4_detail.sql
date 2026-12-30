-- ============================================================================
-- DICT 远见视界 (dict-horizon) V3 增量迁移脚本（MySQL 5.7 兼容）
-- 为 dict_project 增加 DICT4.0 主数据全量留存字段：
--   unique_project_inst_id, dict4_list_json, dict4_title_json,
--   dict4_process_json, dict4_nodes_json, dict4_synced_at
-- ============================================================================

USE `dict_horizon`;

ALTER TABLE `dict_project`
  ADD COLUMN `unique_project_inst_id` VARCHAR(64) NULL COMMENT 'DICT4.0 唯一项目实例ID' AFTER `project_code`,
  ADD COLUMN `dict4_list_json` JSON NULL COMMENT 'DICT4.0 queryPageList 原始全量字段',
  ADD COLUMN `dict4_title_json` JSON NULL COMMENT 'DICT4.0 getOppInfoByOppIdForTitle 抬头详情',
  ADD COLUMN `dict4_process_json` JSON NULL COMMENT 'DICT4.0 getScenarioProcessInformation 场景流程信息',
  ADD COLUMN `dict4_nodes_json` JSON NULL COMMENT 'DICT4.0 mapByUniqueId 场景节点详情',
  ADD COLUMN `dict4_synced_at` DATETIME NULL COMMENT '最近一次从 DICT4.0 同步时间',
  ADD KEY `idx_proj_unique_inst_id` (`unique_project_inst_id`);
