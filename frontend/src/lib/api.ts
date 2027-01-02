import { collectLoginRiskContext, getDeviceFingerprint } from "@/lib/risk-sensor";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  (process.env.NODE_ENV === "production" ? "/api/v1" : "http://127.0.0.1:8000/api/v1");

const TOKEN_STORAGE_KEY = "dict_horizon_access_token";
const LAST_USERNAME_KEY = "dict_horizon_last_username";
const PAW_TOKEN_STORAGE_KEY = "dict_horizon_paw_token";

export function getStoredPawToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(PAW_TOKEN_STORAGE_KEY);
}

export function setStoredPawToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.sessionStorage.setItem(PAW_TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(PAW_TOKEN_STORAGE_KEY);
  }
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function getLastUsername(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(LAST_USERNAME_KEY) || "";
}

export function setLastUsername(username: string): void {
  if (typeof window === "undefined") return;
  if (username.trim()) {
    window.localStorage.setItem(LAST_USERNAME_KEY, username.trim());
  }
}

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  request_id: string;
}

export interface BehaviorChallengeData {
  challenge_id: string;
  mode: "desktop" | "mobile";
  key_codes: string[];
  key_labels: string[];
  target_pct: number;
  tolerance_pct: number;
  hold_ms_min: number;
  expires_in: number;
}

export interface BehaviorProofPayload {
  mode: "desktop" | "mobile";
  pressed_codes: string[];
  keys_held_during_drag: boolean;
  key_delta_ms: number;
  key_to_drag_ms: number;
  hold_ms: number;
  final_pct: number;
  duration_ms: number;
  untrusted_events: number;
  points: { t: number; x: number; y: number }[];
}

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  email: string;
  org_id: number | null;
  org_name: string;
  is_system_account: boolean;
  role_codes: string[];
  role_names: string[];
  permissions: string[];
  data_scope: string;
  must_bind_auth_method?: boolean;
}

export interface DemoAccount {
  username: string;
  display_name: string;
  is_system_account: boolean;
  role_codes: string[];
  role_names: string[];
  data_scope: string;
}

export interface PermissionTreeNode {
  module: string;
  label: string;
  children: { code: string; label: string }[];
}

export interface RoleItem {
  id: number;
  role_code: string;
  role_name: string;
  description: string;
  data_scope: string;
  permissions: string[];
  user_count?: number;
}

export interface OrgItem {
  id: number;
  parent_id: number | null;
  org_code: string;
  org_name: string;
  org_level: number;
  region: string;
  status: string;
  user_count?: number;
}

export interface UserItem {
  id: number;
  username: string;
  display_name: string;
  email: string;
  org_id: number | null;
  org_name: string;
  is_system_account: boolean;
  status: string;
  role_codes: string[];
  role_names: string[];
  last_login_at: string | null;
}

export interface CustomerGroupItem {
  id: number;
  group_code: string;
  name: string;
  org_type: string;
  region: string;
  industry: string;
  org_id: number | null;
  org_name: string;
  account_manager_id: number | null;
  account_manager_name: string;
}

export interface ScopedOpportunityItem {
  id: number;
  opportunity_code: string;
  name: string;
  customer_name: string;
  region: string;
  industry: string;
  budget_clue: string;
  priority: string;
  status: string;
  source_url: string;
  is_focused?: boolean;
  focus_until?: string | null;
  focus_remaining_days?: number;
  max_focus_days?: number;
}

export interface ScopedOpportunitiesResponse {
  data_scope: string;
  role_names: string[];
  total: number;
  items: ScopedOpportunityItem[];
}

export interface AuditLogItem {
  id: number;
  request_id: string;
  username: string;
  role_code: string;
  action: string;
  resource_type: string;
  resource_id: string;
  result: string;
  client_ip: string;
  detail: Record<string, unknown>;
  created_at: string | null;
}

export interface SensitiveWordItem {
  id: number;
  word: string;
  category: string;
  severity: string;
  replacement_hint: string;
  is_enabled: boolean;
}

export interface ComplianceCheckResult {
  passed: boolean;
  blocked: boolean;
  match_count: number;
  matches: {
    id: number;
    word: string;
    category: string;
    severity: string;
    replacement_hint: string;
  }[];
  compliance_notice: string;
}

export interface SystemTaskRunItem {
  id: number;
  task_type: string;
  trigger_mode: string;
  triggered_by: string;
  status: string;
  summary: string;
  detail: Record<string, unknown>;
  started_at: string | null;
  finished_at: string | null;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const deviceFp = getDeviceFingerprint();
  if (deviceFp) {
    headers.set("X-Device-Fingerprint", deviceFp);
  }
  const pawToken = getStoredPawToken();
  if (pawToken) {
    headers.set("X-Paw-Token", pawToken);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    let detail = `请求失败 (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = String(errBody.detail);
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }
  return (await res.json()) as ApiResponse<T>;
}

export const api = {
  login: (username: string, password: string) =>
    apiRequest<{ access_token: string; token_type: string; user: AuthUser }>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify({
          username,
          password,
          risk_context: collectLoginRiskContext(),
        }),
      }
    ),
  queryAuthMethods: (username: string) =>
    apiRequest<{
      username: string;
      is_system_account: boolean;
      default_method: string;
      methods: { code: string; label: string; hint: string }[];
    }>("/auth/methods", {
      method: "POST",
      body: JSON.stringify({ username }),
    }),
  getBehaviorChallenge: (mode: "desktop" | "mobile" = "desktop") =>
    apiRequest<BehaviorChallengeData>(`/auth/behavior-challenge?mode=${mode}`),
  sendSmsCode: (payload: {
    username: string;
    challenge_id: string;
    behavior_proof: BehaviorProofPayload;
  }) =>
    apiRequest<{
      sms_token: string;
      masked_phone: string;
      expires_in: number;
      cooldown: number;
    }>("/auth/sms/send", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  loginByMethod: (
    username: string,
    method: string,
    credential = "",
    smsToken = ""
  ) =>
    apiRequest<{
      access_token: string;
      token_type: string;
      auth_method: string;
      user: AuthUser;
    }>("/auth/login-method", {
      method: "POST",
      body: JSON.stringify({
        username,
        method,
        credential,
        sms_token: smsToken,
        risk_context: collectLoginRiskContext(),
      }),
    }),
  me: () => apiRequest<AuthUser>("/auth/me"),
  authBindings: () =>
    apiRequest<{
      phone: string;
      wechat_id: string;
      passkey_enabled: boolean;
      passkey_label: string;
      password_configured: boolean;
      must_bind_auth_method: boolean;
      bound_methods: string[];
    }>("/auth/bindings"),
  updateAuthBindings: (payload: {
    phone?: string;
    wechat_id?: string;
    passkey_enabled?: boolean;
    passkey_label?: string;
    new_password?: string;
  }) =>
    apiRequest<{
      phone: string;
      wechat_id: string;
      passkey_enabled: boolean;
      passkey_label: string;
      password_configured: boolean;
      must_bind_auth_method: boolean;
      bound_methods: string[];
    }>("/auth/bindings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  issueActivationCode: (userId: number, validDays = 7) =>
    apiRequest<{
      id: number;
      code: string;
      user_id: number;
      username: string;
      is_used: boolean;
      expires_at: string | null;
    }>("/auth/activation-codes", {
      method: "POST",
      body: JSON.stringify({ user_id: userId, valid_days: validDays }),
    }),
  passkeyCredentials: () =>
    apiRequest<
      {
        id: number;
        credential_id: string;
        device_label: string;
        transports: string[];
        sign_count: number;
        last_used_at: string | null;
        created_at: string | null;
      }[]
    >("/auth/passkey/credentials"),
  passkeyRegisterOptions: () =>
    apiRequest<{
      challenge: string;
      rp: { name: string; id: string };
      user: { id: string; name: string; displayName: string };
      pubKeyCredParams: { type: "public-key"; alg: number }[];
      timeout: number;
      attestation: AttestationConveyancePreference;
      authenticatorSelection: AuthenticatorSelectionCriteria;
      excludeCredentials: { id: string; type: "public-key"; transports?: string[] }[];
    }>("/auth/passkey/register/options", { method: "POST" }),
  passkeyRegisterVerify: (payload: {
    credential_id: string;
    client_data_json: string;
    attestation_object: string;
    public_key_b64?: string;
    transports?: string[];
    device_label?: string;
  }) =>
    apiRequest<{
      id: number;
      credential_id: string;
      device_label: string;
      passkey_enabled: boolean;
    }>("/auth/passkey/register/verify", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deletePasskeyCredential: (credId: number) =>
    apiRequest<{ deleted: boolean; remaining_count: number }>(
      `/auth/passkey/credentials/${credId}`,
      { method: "DELETE" }
    ),
  passkeyLoginOptions: (username: string) =>
    apiRequest<{
      challenge: string;
      rpId: string;
      timeout: number;
      userVerification: UserVerificationRequirement;
      allowCredentials: { id: string; type: "public-key"; transports?: string[] }[];
    }>("/auth/passkey/login/options", {
      method: "POST",
      body: JSON.stringify({ username }),
    }),
  passkeyLoginVerify: (payload: {
    username: string;
    credential_id: string;
    client_data_json: string;
    authenticator_data: string;
    signature: string;
  }) =>
    apiRequest<{
      access_token: string;
      token_type: string;
      auth_method: string;
      user: AuthUser;
    }>("/auth/passkey/login/verify", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        risk_context: collectLoginRiskContext(),
      }),
    }),
  roles: () => apiRequest<RoleItem[]>("/admin/roles"),
  permissionTree: () => apiRequest<PermissionTreeNode[]>("/admin/permission-tree"),
  createRole: (payload: {
    role_code: string;
    role_name: string;
    description?: string;
    data_scope: string;
    permissions: string[];
  }) =>
    apiRequest<RoleItem>("/admin/roles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateRole: (
    roleId: number,
    payload: {
      role_name?: string;
      description?: string;
      data_scope?: string;
      permissions?: string[];
    }
  ) =>
    apiRequest<RoleItem>(`/admin/roles/${roleId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteRole: (roleId: number) =>
    apiRequest<{ deleted: boolean; id: number }>(`/admin/roles/${roleId}`, {
      method: "DELETE",
    }),
  orgs: () => apiRequest<OrgItem[]>("/admin/orgs"),
  createOrg: (payload: {
    parent_id?: number | null;
    org_code: string;
    org_name: string;
    org_level?: number;
    region?: string;
    status?: string;
  }) =>
    apiRequest<OrgItem>("/admin/orgs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateOrg: (
    orgId: number,
    payload: {
      parent_id?: number | null;
      org_name?: string;
      org_level?: number;
      region?: string;
      status?: string;
    }
  ) =>
    apiRequest<OrgItem>(`/admin/orgs/${orgId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteOrg: (orgId: number) =>
    apiRequest<{ deleted: boolean; id: number }>(`/admin/orgs/${orgId}`, {
      method: "DELETE",
    }),
  users: () => apiRequest<UserItem[]>("/admin/users"),
  createUser: (payload: {
    username: string;
    display_name: string;
    password: string;
    email?: string;
    org_id?: number | null;
    role_code: string;
  }) =>
    apiRequest<{ id: number; username: string; role_code: string }>(
      "/admin/users",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  updateUserStatus: (userId: number, status: string) =>
    apiRequest<{ id: number; status: string }>(`/admin/users/${userId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  updateUser: (
    userId: number,
    payload: {
      display_name?: string;
      email?: string;
      org_id?: number | null;
      role_code?: string;
      new_password?: string;
    }
  ) =>
    apiRequest<{ id: number; username: string; display_name: string }>(
      `/admin/users/${userId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    ),
  deleteUser: (userId: number) =>
    apiRequest<{ id: number; deleted: boolean }>(`/admin/users/${userId}`, {
      method: "DELETE",
    }),
  customerGroups: () => apiRequest<CustomerGroupItem[]>("/admin/customer-groups"),
  scopedOpportunities: () =>
    apiRequest<ScopedOpportunitiesResponse>("/admin/opportunities/scoped-preview"),
  auditLogs: (limit = 50) =>
    apiRequest<AuditLogItem[]>(`/admin/audit-logs?limit=${limit}`),
  sensitiveWords: () =>
    apiRequest<SensitiveWordItem[]>("/compliance/sensitive-words"),
  createSensitiveWord: (payload: {
    word: string;
    category: string;
    severity: string;
    replacement_hint: string;
  }) =>
    apiRequest<{ id: number; word: string; severity: string }>(
      "/compliance/sensitive-words",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
  checkText: (text: string) =>
    apiRequest<ComplianceCheckResult>("/compliance/check-text", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  systemTaskRuns: () => apiRequest<SystemTaskRunItem[]>("/system-jobs/runs"),
  triggerAutoCrawl: () =>
    apiRequest<SystemTaskRunItem>("/system-jobs/auto-crawl", { method: "POST" }),
  triggerNightlyAiAudit: () =>
    apiRequest<SystemTaskRunItem>("/system-jobs/nightly-ai-audit", {
      method: "POST",
    }),

  // 客户管理（13N 联系人、项目开展、跟进 — 支持分页与等级检索）
  customers: (params?: {
    q?: string;
    region?: string;
    grade?: string;
    has_projects?: boolean;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.region) qs.set("region", params.region);
    if (params?.grade) qs.set("grade", params.grade);
    if (params?.has_projects) qs.set("has_projects", "true");
    if (params?.page) qs.set("page", String(params.page));
    if (params?.page_size) qs.set("page_size", String(params.page_size));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<CustomersListResponse>(`/customers${suffix}`);
  },
  customerDetail: (id: number) =>
    apiRequest<CustomerDetailResponse>(`/customers/${id}`),
  addCustomerContact: (
    customerId: number,
    payload: {
      tier_13n: string;
      name: string;
      title: string;
      department: string;
      phone: string;
      role_in_decision: string;
      relationship_level: string;
      notes?: string;
    }
  ) =>
    apiRequest<{ id: number }>(`/customers/${customerId}/contacts`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  addCustomerFollowup: (
    customerId: number,
    payload: {
      contact_name: string;
      followup_type: string;
      content: string;
      next_plan: string;
    }
  ) =>
    apiRequest<{ id: number }>(`/customers/${customerId}/followups`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // 项目管理、每周进展、份额与市公司评分口径
  projects: (params?: { bid_outcome?: string; health_status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.bid_outcome) qs.set("bid_outcome", params.bid_outcome);
    if (params?.health_status) qs.set("health_status", params.health_status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<ProjectsListResponse>(`/projects${suffix}`);
  },
  updateProjectOutcome: (
    projectId: number,
    payload: {
      bid_outcome: string;
      health_status?: string;
      competitor_name?: string;
    }
  ) =>
    apiRequest<{ id: number; bid_outcome: string }>(
      `/projects/${projectId}/outcome`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),
  addProjectWeeklyUpdate: (
    projectId: number,
    payload: {
      week_label: string;
      progress_summary: string;
      next_week_plan: string;
      risks_or_blockers: string;
      health_snapshot: string;
    }
  ) =>
    apiRequest<{ id: number }>(`/projects/${projectId}/weekly-updates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateCityScoringPolicy: (payload: {
    policy_name?: string;
    count_share_weight: number;
    amount_share_weight: number;
    target_count_share: number;
    target_amount_share: number;
    exclude_ignored: boolean;
    base_score: number;
    bonus_cap: number;
  }) =>
    apiRequest<{ id: number; policy_name: string }>("/projects/scoring-policy", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  projectDict4Detail: (projectId: number) =>
    apiRequest<{
      id: number;
      project_code: string;
      unique_project_inst_id: string | null;
      name: string;
      dict4_synced_at: string | null;
      list_json: Record<string, unknown> | null;
      title_json: Record<string, unknown> | null;
      process_json: Record<string, unknown> | null;
      nodes_json: Record<string, unknown> | null;
    }>(`/projects/${projectId}/dict4-detail`),
  projectDetail: (projectId: number) =>
    apiRequest<ProjectFullDetailResponse>(`/projects/${projectId}/detail`),

  // 数据分析（月/季/年收入、大项目潜力、自然语言口径）
  analyticsOverview: (payload: {
    nl_query?: string;
    granularity?: string;
    exclude_ignored?: boolean;
  }) =>
    apiRequest<AnalyticsOverviewResponse>("/analytics/overview", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // 接口扩展（商机数据源 & MCP 服务器）
  dataSources: () => apiRequest<DataSourceItem[]>("/integrations/sources"),
  createDataSource: (payload: {
    name: string;
    source_type: string;
    base_url: string;
    region: string;
    industry: string;
  }) =>
    apiRequest<{ id: number; name: string }>("/integrations/sources", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  toggleDataSource: (id: number) =>
    apiRequest<{ id: number; is_enabled: boolean }>(
      `/integrations/sources/${id}/toggle`,
      { method: "PATCH" }
    ),
  mcpServers: () => apiRequest<McpServerItem[]>("/integrations/mcp-servers"),
  createMcpServer: (payload: {
    name: string;
    server_code: string;
    transport: string;
    endpoint_url: string;
    auth_type: string;
    description: string;
    capabilities: string[];
  }) =>
    apiRequest<{ id: number; server_code: string }>("/integrations/mcp-servers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  pingMcpServer: (id: number) =>
    apiRequest<{ id: number; health_status: string }>(
      `/integrations/mcp-servers/${id}/ping`,
      { method: "POST" }
    ),
  dictSyncStatus: () =>
    apiRequest<{
      has_synced: boolean;
      last_synced_at: string | null;
      triggered_by: string | null;
      summary: string;
      detail: Record<string, unknown>;
    }>("/integrations/dict-sync/status"),
  setFocus: (
    entityType: "customer" | "opportunity" | "project",
    entityId: number,
    days: number
  ) =>
    apiRequest<{
      entity_type: string;
      entity_id: number;
      is_focused: boolean;
      focus_until: string | null;
      focus_remaining_days: number;
      max_focus_days: number;
    }>(`/focus/${entityType}/${entityId}`, {
      method: "PATCH",
      body: JSON.stringify({ days }),
    }),

  // 商机雷达：四川省公共资源交易信息网（绵阳 S004）
  scRadarStatus: () =>
    apiRequest<ScRadarStatusResponse>("/radar/sc-ggzyjy/status"),
  scRadarCrawl: (payload: {
    days_back?: number;
    max_items?: number;
    keyword?: string;
  }) =>
    apiRequest<{
      id: number;
      status: string;
      summary: string;
      detail: Record<string, unknown>;
      finished_at: string | null;
    }>("/radar/sc-ggzyjy/crawl", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  scRadarRematch: () =>
    apiRequest<{ total_checked: number; matched_count: number }>(
      "/radar/sc-ggzyjy/rematch",
      { method: "POST" }
    ),
  scRadarItems: (params?: {
    q?: string;
    only_matched?: boolean;
    region?: string;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.only_matched) qs.set("only_matched", "true");
    if (params?.region) qs.set("region", params.region);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.page_size) qs.set("page_size", String(params.page_size));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<{
      items: ScRadarItem[];
      total: number;
      page: number;
      page_size: number;
    }>(`/radar/sc-ggzyjy/items${suffix}`);
  },

  // 系统管理：采集器插件管理
  collectorPlugins: () =>
    apiRequest<CollectorPluginsListResponse>("/plugins"),
  pluginQuickActions: (mountTarget?: string) => {
    const q = mountTarget ? `?mount_target=${encodeURIComponent(mountTarget)}` : "";
    return apiRequest<PluginQuickActionItem[]>(`/plugins/quick-actions${q}`);
  },
  scanCollectorPlugins: () =>
    apiRequest<{
      plugins_dir: string;
      loaded_count: number;
      error_count: number;
      plugin_ids: string[];
      file_errors: { file_name: string; error: string }[];
    }>("/plugins/scan", { method: "POST" }),
  updateCollectorPlugin: (
    pluginId: string,
    payload: {
      is_enabled?: boolean;
      schedule?: string;
      schedule_enabled?: boolean;
      config?: Record<string, unknown>;
    }
  ) =>
    apiRequest<{
      plugin_id: string;
      is_enabled: boolean;
      schedule: string;
      schedule_enabled: boolean;
      config: Record<string, unknown>;
    }>(`/plugins/${encodeURIComponent(pluginId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  runCollectorPlugin: (pluginId: string, config?: Record<string, unknown>) =>
    apiRequest<{
      id: number;
      task_type: string;
      status: string;
      summary: string;
      detail: Record<string, unknown>;
      finished_at: string | null;
    }>(`/plugins/${encodeURIComponent(pluginId)}/run`, {
      method: "POST",
      body: JSON.stringify({ config: config || null }),
    }),
  runPluginQuickAction: (pluginId: string, actionId: string) =>
    apiRequest<{
      id: number;
      task_type: string;
      status: string;
      summary: string;
      detail: Record<string, unknown>;
      finished_at: string | null;
    }>(
      `/plugins/${encodeURIComponent(pluginId)}/actions/${encodeURIComponent(actionId)}`,
      { method: "POST" }
    ),

  // 远程 MCP 只读访问令牌签发
  issueMcpToken: (validDays = 30) =>
    apiRequest<{
      token: string;
      expires_at: string;
      scope: string;
      data_scope: string;
    }>("/mcp/token", {
      method: "POST",
      body: JSON.stringify({ valid_days: validDays }),
    }),

  // 账号风控体系
  riskOverview: () => apiRequest<RiskOverviewResponse>("/risk/overview"),
  updateRiskSettings: (autoBanEnabled: boolean) =>
    apiRequest<{ auto_ban_enabled: boolean }>("/risk/settings", {
      method: "PUT",
      body: JSON.stringify({ auto_ban_enabled: autoBanEnabled }),
    }),
  reportBehaviorAnomaly: (payload: {
    rule_code: "auto_clicker" | "suspected_ai_assistant" | "suspected_crawler";
    device_fp?: string;
    detail?: Record<string, unknown>;
  }) =>
    apiRequest<{
      user_id: number;
      risk_score: number;
      status: string;
      banned: boolean;
      ban_message: string;
      event_id: number;
    }>("/risk/report-behavior", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  unbanRiskUser: (userId: number, clearFingerprints = true) =>
    apiRequest<{ user_id: number; username: string; risk_score: number; status: string }>(
      `/risk/users/${userId}/unban`,
      {
        method: "POST",
        body: JSON.stringify({ clear_fingerprints: clearFingerprints }),
      }
    ),
  triggerRiskRule: (
    userId: number,
    payload: { rule_code: string; client_ip?: string; device_fp?: string; note?: string }
  ) =>
    apiRequest<{
      user_id: number;
      username: string;
      risk_score: number;
      status: string;
      banned: boolean;
      ban_message: string;
    }>(`/risk/users/${userId}/trigger-rule`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // 行业动态（腾讯新闻绵阳频道：集团、商机与业务推荐）
  industryNews: (params?: {
    q?: string;
    industry?: string;
    only_high_value?: boolean;
    page?: number;
    page_size?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.industry) qs.set("industry", params.industry);
    if (params?.only_high_value) qs.set("only_high_value", "true");
    if (params?.page) qs.set("page", String(params.page));
    if (params?.page_size) qs.set("page_size", String(params.page_size));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest<IndustryNewsListResponse>(`/signals/news${suffix}`);
  },
  crawlIndustryNews: (payload: { keyword?: string; max_items?: number }) =>
    apiRequest<{
      id: number;
      status: string;
      summary: string;
      detail: Record<string, unknown>;
      finished_at: string | null;
    }>("/signals/news/crawl", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // CatPaw WASM PoW 护盾
  pawConfig: () =>
    apiRequest<{
      enabled: boolean;
      bits: number;
      worker_type: string;
      token_ttl_sec: number;
      verified: boolean;
    }>("/paw/config"),
  updatePawConfig: (payload: {
    enabled?: boolean;
    bits?: number;
    worker_type?: string;
  }) =>
    apiRequest<{
      enabled: boolean;
      bits: number;
      worker_type: string;
      token_ttl_sec: number;
    }>("/paw/config", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  pawChallenge: (scope = "dict-horizon:login") =>
    apiRequest<{
      enabled: boolean;
      task_id: string;
      seed: string;
      exp: number;
      bits: number;
      scope: string;
      ua_hash: string;
      worker_type: string;
      prefix: string;
    }>("/paw/challenge", {
      method: "POST",
      body: JSON.stringify({ scope }),
    }),
  pawVerify: (taskId: string, nonce: string) =>
    apiRequest<{
      verified: boolean;
      paw_token: string;
      digest_hex: string;
      bits: number;
      expires_in: number;
    }>("/paw/verify", {
      method: "POST",
      body: JSON.stringify({ task_id: taskId, nonce }),
    }),
};

export const EXTENSION_DOWNLOAD_URL = `${API_BASE_URL}/integrations/extension/download`;

export interface CustomersListResponse {
  items: CustomerSummaryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface CustomerSummaryItem {
  id: number;
  group_code: string;
  name: string;
  grade: string;
  priority_score: number;
  score_breakdown: {
    grade_score: number;
    project_score: number;
    amount_score: number;
    followup_score: number;
    days_since_followup: number | null;
  };
  followup_alert: string;
  org_type: string;
  region: string;
  industry: string;
  org_name: string;
  account_manager_name: string;
  tags: string[];
  contact_13n_summary: { "1": number; "3": number; N: number };
  contact_total: number;
  project_total: number;
  active_project_count: number;
  has_active_opportunity: boolean;
  won_project_count: number;
  won_amount_wan: number;
  pipeline_amount_wan: number;
  last_followup_at: string | null;
  last_followup_summary: string;
  is_focused?: boolean;
  focus_until?: string | null;
  focus_remaining_days?: number;
  max_focus_days?: number;
}

export interface CustomerDetailResponse {
  customer: {
    id: number;
    group_code: string;
    name: string;
    org_type: string;
    region: string;
    industry: string;
    org_name: string;
    account_manager_name: string;
    tags: string[];
    notes: string;
  };
  contacts_13n: {
    id: number;
    tier_13n: string;
    name: string;
    title: string;
    department: string;
    phone: string;
    role_in_decision: string;
    relationship_level: string;
    notes: string;
  }[];
  projects: {
    id: number;
    project_code: string;
    name: string;
    amount_wan: number;
    contract_amount_wan: number | null;
    stage: string;
    health_status: string;
    bid_outcome: string;
    competitor_name: string;
    revenue_month: string;
    last_followup_at: string | null;
  }[];
  followups: {
    id: number;
    author_name: string;
    contact_name: string;
    followup_type: string;
    content: string;
    next_plan: string;
    followed_at: string | null;
  }[];
}

export interface ShareSummary {
  counts: {
    total: number;
    in_progress: number;
    won: number;
    lost_competitor: number;
    ignored: number;
    effective_market_count: number;
  };
  amounts_wan: {
    in_progress: number;
    won: number;
    lost_competitor: number;
    ignored: number;
    effective_market_amount: number;
  };
  shares: {
    count_share: number;
    count_share_pct: number;
    amount_share: number;
    amount_share_pct: number;
  };
  city_scoring: {
    policy_code: string;
    policy_name: string;
    exclude_ignored: boolean;
    count_share_weight: number;
    amount_share_weight: number;
    target_count_share_pct: number;
    target_amount_share_pct: number;
    base_score: number;
    bonus_cap: number;
    computed_score: number;
    formula_note: string;
  };
}

export interface ProjectItem {
  id: number;
  project_code: string;
  opportunity_code?: string;
  unique_project_inst_id?: string | null;
  has_dict4_detail?: boolean;
  dict4_synced_at?: string | null;
  name: string;
  customer_id: number;
  customer_name: string;
  region: string;
  industry: string;
  amount_wan: number;
  contract_amount_wan: number | null;
  stage: string;
  progress_pct?: number;
  current_node_name?: string;
  health_status: string;
  health_reason: string;
  bid_outcome: string;
  competitor_name: string;
  revenue_month: string;
  owner_name: string;
  solution_manager_name: string;
  last_followup_at: string | null;
  is_focused?: boolean;
  focus_until?: string | null;
  focus_remaining_days?: number;
  max_focus_days?: number;
  weekly_updates: {
    id: number;
    week_label: string;
    progress_summary: string;
    next_week_plan: string;
    risks_or_blockers: string;
    health_snapshot: string;
    author_name: string;
    created_at: string | null;
  }[];
}

export interface ProjectsListResponse {
  items: ProjectItem[];
  share_summary: ShareSummary;
}

export interface ProjectFullDetailResponse {
  project: {
    id: number;
    project_code: string;
    opportunity_code: string;
    unique_project_inst_id: string | null;
    name: string;
    customer_id: number;
    customer_name: string;
    region: string;
    industry: string;
    amount_wan: number;
    contract_amount_wan: number | null;
    stage: string;
    health_status: string;
    health_reason: string;
    bid_outcome: string;
    competitor_name: string;
    owner_name: string;
    solution_manager_name: string;
    last_followup_at: string | null;
    is_focused?: boolean;
    focus_until?: string | null;
    focus_remaining_days?: number;
    max_focus_days?: number;
  };
  logs: {
    id: string;
    log_type: string;
    log_type_label: string;
    title: string;
    content: string;
    extra: string;
    risk: string;
    actor: string;
    created_at: string | null;
  }[];
  industry_signals: {
    id: number;
    title: string;
    signal_type: string;
    source_name: string;
    source_url: string;
    region: string;
    industry: string;
    department: string;
    summary: string;
    alert_level: string;
    published_at: string | null;
    collected_at: string | null;
  }[];
  similar_biddings: {
    id: string;
    source: string;
    code: string;
    name: string;
    customer_name: string;
    region: string;
    industry: string;
    amount_wan: number | null;
    budget_clue: string;
    status_label: string;
    source_url: string;
    updated_at: string | null;
  }[];
  dict4: {
    unique_project_inst_id: string | null;
    dict4_synced_at: string | null;
    list_json: Record<string, unknown> | null;
    title_json: Record<string, unknown> | null;
    process_json: Record<string, unknown> | null;
    nodes_json: Record<string, unknown> | null;
  };
}

export interface RevenuePeriodPoint {
  period: string;
  won_wan: number;
  pipeline_wan: number;
  lost_wan: number;
}

export interface AnalyticsOverviewResponse {
  effective_criteria: {
    granularity: string;
    region: string | null;
    industry: string | null;
    year: string | null;
    quarter: number | null;
    min_amount_wan: number | null;
    exclude_ignored: boolean;
    nl_query: string;
    applied_rules: string[];
  };
  revenue_summary: {
    monthly: RevenuePeriodPoint[];
    quarterly: RevenuePeriodPoint[];
    yearly: RevenuePeriodPoint[];
  };
  share_summary: ShareSummary;
  big_project_insights: {
    customer_id: number;
    customer_name: string;
    region: string;
    industry: string;
    propensity_score: number;
    propensity_level: string;
    won_amount_wan: number;
    active_pipeline_wan: number;
    contact_count: number;
    drivers: string[];
    recommended_action: string;
  }[];
  matched_project_count: number;
}

export interface DataSourceItem {
  id: number;
  name: string;
  source_type: string;
  base_url: string;
  region: string;
  industry: string;
  schedule_cron: string;
  respect_robots: boolean;
  compliance_status: string;
  compliance_note: string;
  is_enabled: boolean;
  last_status: string;
  last_run_at: string | null;
}

export interface McpServerItem {
  id: number;
  name: string;
  server_code: string;
  transport: string;
  endpoint_url: string;
  auth_type: string;
  description: string;
  capabilities: string[];
  is_enabled: boolean;
  health_status: string;
  last_checked_at: string | null;
}

export interface ScRadarStatusResponse {
  source_name: string;
  scheduler: {
    enabled: boolean;
    schedule_label: string;
    next_run_at: string | null;
  };
  total_stored: number;
  matched_stored: number;
  last_run: {
    id: number;
    status: string;
    trigger_mode: string;
    triggered_by: string;
    summary: string;
    detail: Record<string, unknown>;
    started_at: string | null;
    finished_at: string | null;
  } | null;
}

export interface ScRadarMatchedOpp {
  entity_type: "opportunity" | "project";
  entity_id: number;
  code: string;
  name: string;
  customer_name: string;
  amount_wan: number | null;
  match_score: number;
  reasons: string[];
  alert_hint: string;
}

export interface ScRadarItem {
  id: number;
  title: string;
  source_url: string;
  published_at: string | null;
  collected_at: string | null;
  region: string;
  industry: string;
  department: string;
  extracted: {
    title?: string;
    announcement_type?: string;
    trading_source?: string;
    region?: string;
    industry?: string;
    buyer_name?: string;
    agency_name?: string;
    winner_name?: string;
    budget_text?: string;
    budget_wan?: number | null;
    win_text?: string;
    win_wan?: number | null;
    bid_open_time?: string;
    contact_phone?: string;
    summary?: string;
  };
  matched_opportunities: ScRadarMatchedOpp[];
}

export interface CollectorPluginConfigField {
  key: string;
  label: string;
  field_type: "string" | "number" | "boolean" | "select";
  default: string | number | boolean;
  description: string;
  placeholder?: string;
  options?: string[];
}

export interface PluginQuickActionSpec {
  action_id: string;
  label: string;
  description: string;
  icon: string;
  mount_target: string;
  params_override: Record<string, unknown>;
}

export interface PluginQuickActionItem extends PluginQuickActionSpec {
  plugin_id: string;
  plugin_name: string;
  plugin_logo: string;
  plugin_logo_color: string;
}

export interface CollectorPluginItem {
  plugin_id: string;
  file_name: string;
  file_path: string;
  load_status: string;
  load_error: string;
  is_enabled: boolean;
  schedule: string;
  schedule_enabled: boolean;
  config: Record<string, unknown>;
  last_run_at: string | null;
  last_status: string;
  last_summary: string;
  meta: {
    plugin_id: string;
    name: string;
    version: string;
    author: string;
    logo: string;
    logo_color: string;
    description: string;
    source_type: string;
    base_url: string;
    default_region: string;
    default_industry: string;
    default_schedule: string;
    quick_actions: PluginQuickActionSpec[];
    config_schema: CollectorPluginConfigField[];
  };
}

export interface CollectorPluginsListResponse {
  plugins_dir: string;
  total_loaded: number;
  enabled_count: number;
  items: CollectorPluginItem[];
  file_errors: { file_name: string; error: string }[];
}

export interface RiskProfileItem {
  user_id: number;
  username: string;
  display_name: string;
  risk_score: number;
  status: string;
  ban_reason: string;
  banned_at: string | null;
  last_login_ip: string;
  last_login_region: string;
  last_login_isp: string;
  last_device_fp: string;
}

export interface RiskEventItem {
  id: number;
  user_id: number | null;
  username: string;
  rule_code: string;
  rule_name: string;
  severity: string;
  score_delta: number;
  score_after: number;
  action_taken: string;
  client_ip: string;
  device_fp: string;
  ip_region: string;
  isp: string;
  detail: Record<string, unknown>;
  created_at: string | null;
}

export interface RiskOverviewResponse {
  summary: {
    total_users: number;
    banned_users: number;
    warning_users: number;
    active_banned_fingerprints: number;
    recent_events_count: number;
    ban_threshold: number;
    auto_ban_enabled?: boolean;
  };
  rules: {
    code: string;
    name: string;
    delta: number;
    severity: string;
    auto_ban: boolean;
  }[];
  profiles: RiskProfileItem[];
  banned_fingerprints: {
    id: number;
    fp_type: string;
    fp_value: string;
    source_user_id: number | null;
    source_username: string;
    reason: string;
    created_at: string | null;
  }[];
  events: RiskEventItem[];
}

export interface IndustryNewsItem {
  id: number;
  title: string;
  source_url: string;
  source_name: string;
  published_at: string | null;
  collected_at: string | null;
  region: string;
  industry: string;
  summary: string;
  mentioned_orgs: string[];
  matched_crm_customers: {
    id: number;
    name: string;
    industry: string;
    region: string;
  }[];
  opportunity_clues: string[];
  business_recommendations: {
    industry: string;
    product: string;
    priority: string;
    reason: string;
  }[];
  opportunity_value_score: number;
  matched_opportunities: ScRadarMatchedOpp[];
}

export interface IndustryNewsListResponse {
  items: IndustryNewsItem[];
  total: number;
  high_value_count: number;
  orgs_extracted_total: number;
  industries: string[];
  page: number;
  page_size: number;
}
