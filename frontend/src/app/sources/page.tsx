"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Database,
  Globe,
  Lock,
  PlugZap,
  Plus,
  RefreshCw,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { RemoteMcpCard } from "@/components/sources/remote-mcp-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, DataSourceItem, McpServerItem } from "@/lib/api";

export default function SourcesAndMcpPage() {
  const { user, loading } = useAuth();
  const [sources, setSources] = useState<DataSourceItem[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [sName, setSName] = useState("");
  const [sType, setSType] = useState("bidding");
  const [sUrl, setSUrl] = useState("");
  const [sRegion, setSRegion] = useState("全省");

  const [mName, setMName] = useState("");
  const [mCode, setMCode] = useState("");
  const [mTransport, setMTransport] = useState("streamable_http");
  const [mEndpoint, setMEndpoint] = useState("");
  const [mDesc, setMDesc] = useState("");
  const [mTools, setMTools] = useState("search_tenders, query_policy");

  const loadAll = useCallback(async () => {
    if (!user) return;
    try {
      const [sRes, mRes] = await Promise.all([
        api.dataSources(),
        api.mcpServers(),
      ]);
      setSources(sRes.data);
      setMcpServers(mRes.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载接口扩展配置失败");
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleAddSource() {
    if (!sName.trim() || !sUrl.trim()) return;
    setErr("");
    setMsg("");
    try {
      await api.createDataSource({
        name: sName.trim(),
        source_type: sType,
        base_url: sUrl.trim(),
        region: sRegion.trim() || "全省",
        industry: "全行业",
      });
      setSName("");
      setSUrl("");
      setMsg("已添加新的公开商机数据源");
      void loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "添加数据源失败（需系统管理员权限）");
    }
  }

  async function handleAddMcp() {
    if (!mName.trim() || !mCode.trim() || !mEndpoint.trim()) return;
    setErr("");
    setMsg("");
    try {
      await api.createMcpServer({
        name: mName.trim(),
        server_code: mCode.trim(),
        transport: mTransport,
        endpoint_url: mEndpoint.trim(),
        auth_type: "bearer",
        description: mDesc.trim(),
        capabilities: mTools
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      });
      setMName("");
      setMCode("");
      setMEndpoint("");
      setMDesc("");
      setMsg("已注册新的 MCP 服务器");
      void loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "注册 MCP 服务器失败（需系统管理员权限）");
    }
  }

  async function handlePingMcp(id: number) {
    setErr("");
    setMsg("");
    try {
      const res = await api.pingMcpServer(id);
      setMsg(`MCP 探测完成：状态 ${res.data.health_status}`);
      void loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "探测失败");
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以管理商机数据源与 MCP 服务器
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  const enabledSources = sources.filter((s) => s.is_enabled).length;
  const healthyMcp = mcpServers.filter((m) => m.health_status === "healthy").length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            接口扩展中心（商机数据源与 MCP 服务器）
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            公开商机数据源与 MCP 服务器接入管理
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void loadAll()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          刷新
        </Button>
      </div>

      {/* 远程 MCP 对外接入卡片 */}
      <RemoteMcpCard />

      {/* 核心关键指标卡 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500">已挂载 MCP 服务器</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-900">{mcpServers.length} 个</div>
            <p className="mt-1 text-xs text-slate-500">健康在线：{healthyMcp} 个</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500">公开商机数据源</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-700">{sources.length} 个</div>
            <p className="mt-1 text-xs text-slate-500">当前启用：{enabledSources} 个</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-slate-900">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500">暴露 MCP 工具总数</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {mcpServers.reduce((acc, m) => acc + m.capabilities.length, 0)} 项
            </div>
            <p className="mt-1 text-xs text-slate-500">供 AI 研判、风控与商机雷达调用</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500">活跃接入通道</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-800">
              {enabledSources + healthyMcp} 路
            </div>
            <p className="mt-1 text-xs text-slate-500">数据源与 MCP 在线通道合计</p>
          </CardContent>
        </Card>
      </div>

      {msg && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      )}
      {err && (
        <Alert variant="destructive">
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="mcp" className="space-y-4">
        <TabsList>
          <TabsTrigger value="mcp">MCP 服务器卡片（{mcpServers.length}）</TabsTrigger>
          <TabsTrigger value="sources">商机数据源卡片（{sources.length}）</TabsTrigger>
        </TabsList>

        <TabsContent value="mcp" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {mcpServers.map((m) => (
              <Card
                key={m.id}
                className={`border-l-4 ${
                  m.health_status === "healthy"
                    ? "border-l-emerald-600"
                    : "border-l-slate-400"
                }`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PlugZap className="h-4 w-4 text-blue-600" />
                      <CardTitle className="text-base">{m.name}</CardTitle>
                    </div>
                    <Badge
                      className={
                        m.health_status === "healthy"
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-500 text-white"
                      }
                    >
                      {m.health_status}
                    </Badge>
                  </div>
                  <CardDescription className="font-mono text-xs">
                    {m.server_code} · {m.transport}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-slate-600">{m.description || "无描述"}</p>
                  <div className="truncate rounded bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-700">
                    {m.endpoint_url}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {m.capabilities.map((cap) => (
                      <Badge key={cap} variant="secondary" className="font-mono text-[11px]">
                        {cap}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="text-[11px] text-slate-400">
                      认证：{m.auth_type}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handlePingMcp(m.id)}
                    >
                      <Activity className="mr-1 h-3.5 w-3.5" />
                      健康探测
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Plus className="h-4 w-4" />
                接入新的 MCP 服务器（系统管理员）
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="grid gap-2.5 sm:grid-cols-3">
                <Input
                  placeholder="服务器名称（如：内部CRM查询MCP）"
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                />
                <Input
                  placeholder="唯一编码（如：mcp_crm_bridge）"
                  value={mCode}
                  onChange={(e) => setMCode(e.target.value)}
                />
                <Select
                  value={mTransport}
                  onValueChange={(v) => {
                    if (v) setMTransport(v);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="传输协议" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="streamable_http">streamable_http</SelectItem>
                    <SelectItem value="sse">sse</SelectItem>
                    <SelectItem value="stdio">stdio</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  className="sm:col-span-2"
                  placeholder="Endpoint URL 或 stdio 启动命令"
                  value={mEndpoint}
                  onChange={(e) => setMEndpoint(e.target.value)}
                />
                <Input
                  placeholder="工具列表（逗号分隔）"
                  value={mTools}
                  onChange={(e) => setMTools(e.target.value)}
                />
              </div>
              <Input
                placeholder="功能描述与安全说明"
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
              />
              <Button size="sm" onClick={() => void handleAddMcp()}>
                注册 MCP 服务器
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sources" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {sources.map((s) => (
              <Card
                key={s.id}
                className={`border-l-4 ${
                  s.is_enabled ? "border-l-emerald-600" : "border-l-slate-300"
                }`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline">{s.source_type}</Badge>
                    <Badge variant={s.is_enabled ? "default" : "secondary"}>
                      {s.is_enabled ? "运行中" : "已停用"}
                    </Badge>
                  </div>
                  <CardTitle className="flex items-center gap-1.5 pt-1 text-base">
                    <Database className="h-4 w-4 text-slate-500" />
                    {s.name}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {s.region} · {s.industry} · 周期 {s.schedule_cron}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-1.5 truncate rounded bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-600">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{s.base_url}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="text-xs text-emerald-700">
                      合规状态：{s.compliance_status}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await api.toggleDataSource(s.id);
                          void loadAll();
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : "切换状态失败");
                        }
                      }}
                    >
                      {s.is_enabled ? "停用" : "启用"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Plus className="h-4 w-4" />
                添加新的公开商机数据源（系统管理员）
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2.5 sm:grid-cols-4">
              <Input
                placeholder="数据源名称"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
              />
              <Select
                value={sType}
                onValueChange={(v) => {
                  if (v) setSType(v);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="数据源类型" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bidding">招标采购 (bidding)</SelectItem>
                  <SelectItem value="gov_open">政务公开 (gov_open)</SelectItem>
                  <SelectItem value="policy">政策发文 (policy)</SelectItem>
                  <SelectItem value="procurement">采购意向 (procurement)</SelectItem>
                  <SelectItem value="industry_news">行业动态 (industry_news)</SelectItem>
                </SelectContent>
              </Select>
              <Input
                placeholder="公开页面 URL"
                value={sUrl}
                onChange={(e) => setSUrl(e.target.value)}
              />
              <div className="flex gap-2">
                <Input
                  placeholder="区域"
                  value={sRegion}
                  onChange={(e) => setSRegion(e.target.value)}
                />
                <Button size="sm" onClick={() => void handleAddSource()}>
                  添加
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
