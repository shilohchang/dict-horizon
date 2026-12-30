import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileCode2,
  Layers,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NAV_ITEMS } from "@/config/navigation";

const PHASE_ROADMAP = [
  {
    phase: "已上线",
    name: "客户管理、项目管理与份额分析",
    highlight: "13N 联系人 · 市公司口径 · NL 分析 · MCP",
    scope: "集团单位隔离、客户 13N 与跟进、项目周报与份额计分、自然语言口径分析、MCP 扩展与审计",
    status: "已完成",
  },
  {
    phase: "规划中",
    name: "商机雷达与动态监测",
    highlight: "多渠道公开监测",
    scope: "公开渠道采集清洗去重、政务/行业动态订阅与预警推送",
    status: "下一阶段",
  },
  {
    phase: "规划中",
    name: "商机识别与商机库",
    highlight: "实体抽取 · 来源溯源",
    scope: "文档自动转商机、多维筛选、商机合并/分配/跟进与原文溯源",
    status: "待启动",
  },
  {
    phase: "规划中",
    name: "可参与研判中心",
    highlight: "多维度规则 + AI 评分",
    scope: "可配置权重评分、依据引用、风险提示与人工复核",
    status: "待启动",
  },
  {
    phase: "规划中",
    name: "知识库、方案与报批中心",
    highlight: "草稿生成 · Word/PDF",
    scope: "能力/案例/模板库、方案与报批草稿生成、人工审核与导出",
    status: "待启动",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* 核心关键数据卡片 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-slate-900">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">
              已上线业务模块
            </CardTitle>
            <Layers className="h-4 w-4 text-slate-400" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold tracking-tight text-slate-900">5 个</div>
            <p className="mt-1 text-xs text-slate-500">
              客户 13N · 项目份额 · NL 分析 · MCP · 权限审计
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">
              角色与权限体系
            </CardTitle>
            <Database className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold tracking-tight text-blue-950">6 类角色</div>
            <p className="mt-1 text-xs text-slate-500">
              集团单位隔离 · 三/四级统筹 · 自动巡检
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">
              智能决策引擎
            </CardTitle>
            <Cpu className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-emerald-950">
              NL 口径 + MCP
            </div>
            <p className="mt-1 text-xs text-slate-500">
              自然语言口径调整与外部工具扩展
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">
              快捷入口
            </CardTitle>
            <FileCode2 className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5 pt-1">
            <Button size="sm" variant="outline" render={<Link href="/projects" />}>
              项目份额
            </Button>
            <Button size="sm" variant="outline" render={<Link href="/reports" />}>
              数据分析
            </Button>
            <Button size="sm" variant="outline" render={<Link href="/customers" />}>
              13N 客户
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* 卡片化路线图与模块导航 */}
      <Tabs defaultValue="modules" className="space-y-4">
        <TabsList>
          <TabsTrigger value="modules">业务功能导航卡片</TabsTrigger>
          <TabsTrigger value="roadmap">分阶段实施进度</TabsTrigger>
        </TabsList>

        <TabsContent value="modules">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {NAV_ITEMS.filter((i) => i.href !== "/").map((item) => (
              <Card
                key={item.href}
                className="flex flex-col justify-between transition hover:border-slate-400 hover:shadow-sm"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{item.title}</CardTitle>
                    <Badge
                      variant={item.phase === "已上线" ? "default" : "secondary"}
                      className={
                        item.phase === "已上线"
                          ? "bg-emerald-600 hover:bg-emerald-600"
                          : ""
                      }
                    >
                      {item.phase}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-2">
                    {item.description}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-between"
                    render={<Link href={item.href} />}
                  >
                    <span>进入模块</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="roadmap">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {PHASE_ROADMAP.map((row) => (
              <Card
                key={row.phase}
                className={
                  row.status === "已完成"
                    ? "border-emerald-200 bg-emerald-50/30"
                    : "bg-white"
                }
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="font-mono">
                      {row.phase}
                    </Badge>
                    {row.status === "已完成" ? (
                      <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-600">
                        <CheckCircle2 className="h-3 w-3" />
                        已完成
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{row.status}</Badge>
                    )}
                  </div>
                  <CardTitle className="pt-1 text-base">{row.name}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="text-sm font-semibold text-blue-800">
                    {row.highlight}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {row.scope}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
