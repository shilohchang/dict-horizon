export const BRAND = {
  repoName: "dict-horizon",
  displayNameZh: "DICT 远见视界",
  displayNameEn: "DICT Horizon",
  fullName: "运营商政企 DICT 商机情报与项目决策支撑系统",
  sloganZh: "从公开信息到 DICT 项目决策",
  sloganEn: "From public signals to DICT project decisions",
  complianceNotice:
    "仅采集公开合法信息；所有 AI 研判、方案与报批内容均为“辅助生成草稿”，须经人工复核后使用。",
} as const;

export interface NavItem {
  title: string;
  href: string;
  icon: string;
  group: string;
  phase: string;
  description: string;
}

export const TOP_NAV_ITEMS: NavItem[] = [
  {
    title: "工作台",
    href: "/",
    icon: "LayoutDashboard",
    group: "",
    phase: "已就绪",
    description: "全局指标概览、快捷入口与项目决策总览。",
  },
  {
    title: "数据分析",
    href: "/reports",
    icon: "BarChart3",
    group: "",
    phase: "已上线",
    description: "月/季/年收入汇总、客户大项目爆出潜力分析与自然语言统计口径。",
  },
];

export const NAV_GROUPS = [
  "客户管理",
  "商机探索",
  "项目管理",
  "材料生成",
  "合规查验",
  "系统管理",
];

export const NAV_ITEMS: NavItem[] = [
  ...TOP_NAV_ITEMS,

  // 1. 客户管理
  {
    title: "客户管理 (13N)",
    href: "/customers",
    icon: "Building2",
    group: "客户管理",
    phase: "已上线",
    description: "集团单位档案、1+3+N 关键联系人体系、项目开展情况与跟进记录。",
  },

  // 2. 商机探索
  {
    title: "意向和招标公告",
    href: "/radar",
    icon: "Radar",
    group: "商机探索",
    phase: "已上线",
    description: "持续监测公共资源交易、采购意向与招标采购公告并自动比对商机。",
  },
  {
    title: "行业动态",
    href: "/signals",
    icon: "BellRing",
    group: "商机探索",
    phase: "阶段 2",
    description: "关键词/地区/部门/行业订阅跟踪与政务、行业动态预警。",
  },

  // 3. 项目管理
  {
    title: "项目管理与份额",
    href: "/projects",
    icon: "FolderKanban",
    group: "项目管理",
    phase: "已上线",
    description: "项目金额、阶段、健康度、每周进展动态，及中标/丢标/忽略份额与市公司口径评分。",
  },

  // 4. 材料生成
  {
    title: "方案中心",
    href: "/proposals",
    icon: "FileText",
    group: "材料生成",
    phase: "阶段 5",
    description: "结合商机与能力/案例库生成章节化方案草稿，支持版本管理与导出。",
  },
  {
    title: "报批中心",
    href: "/approvals",
    icon: "FileCheck2",
    group: "材料生成",
    phase: "阶段 5",
    description: "商机报备、立项请示、审批单草稿生成与 Word/PDF 导出。",
  },
  {
    title: "知识库与模板库",
    href: "/knowledge",
    icon: "BookOpen",
    group: "材料生成",
    phase: "阶段 5",
    description: "能力库、案例库、方案/报批模板、评分规则与敏感词库统一管理。",
  },

  // 5. 合规查验
  {
    title: "研判与风控",
    href: "/assessments",
    icon: "Scale",
    group: "合规查验",
    phase: "阶段 4",
    description: "规则 + AI 多维度可参与评分、风险点识别、依据引用与人工复核。",
  },

  // 6. 系统管理
  {
    title: "用户管理",
    href: "/users",
    icon: "Users",
    group: "系统管理",
    phase: "已上线",
    description: "账号新增、编辑、角色与机构分配、启停控制、重置密码与一次性激活码签发。",
  },
  {
    title: "部门管理",
    href: "/departments",
    icon: "Network",
    group: "系统管理",
    phase: "已上线",
    description: "树形部门组织架构维护、下级部门新增、层级与启停状态管理。",
  },
  {
    title: "角色与权限",
    href: "/roles",
    icon: "KeyRound",
    group: "系统管理",
    phase: "已上线",
    description: "角色维护、数据权限范围配置与菜单功能权限树勾选分配。",
  },
  {
    title: "插件管理",
    href: "/plugins",
    icon: "Puzzle",
    group: "系统管理",
    phase: "已上线",
    description: "卡片化管理采集与扩展插件，支持快捷操作、调度周期与动态参数配置。",
  },
  {
    title: "数据源与 MCP 扩展",
    href: "/sources",
    icon: "PlugZap",
    group: "系统管理",
    phase: "已上线",
    description: "商机数据源扩展配置与 MCP 服务器注册、健康探测及工具能力管理。",
  },
  {
    title: "系统管理与审计",
    href: "/admin",
    icon: "ShieldCheck",
    group: "系统管理",
    phase: "已上线",
    description: "用户、6 类角色权限、敏感词合规检测、自动巡检与审计记录。",
  },
];
