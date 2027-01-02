# 采集器插件目录 (`backend/app/plugins/collectors/`)

将符合规范的 Python 插件文件放入本目录，在 **系统管理 → 插件管理 (`/plugins`)** 点击「重新扫描插件目录」即可自动加载。

## 必须实现的 4 个核心规范
1. **元信息 (`CollectorPluginMeta`)**：声明 `plugin_id`、`name`、`logo`、`logo_color`、`description`、`default_schedule`（调度）。
2. **快捷操作 (`quick_actions`)**：通过 `PluginQuickAction` 声明对外能力入口，并指定 `mount_target`（如 `radar` / `signals`），启用后将自动挂载到对应业务模块顶部。
3. **配置参数 (`config_schema`)**：通过 `PluginConfigField` 声明表单参数（`string` / `number` / `boolean` / `select`），系统自动渲染插件配置页面。
4. **采集逻辑 (`collect(config, existing_url_hashes)`)**：返回标准 `CollectorRunResult`。

完整接入规范与示例模板请查阅：`docs/06-collector-plugin-spec.md`。
