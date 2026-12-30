"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  FileSearch,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { PluginManagerPanel } from "@/components/admin/plugin-manager-panel";
import { RiskControlPanel } from "@/components/admin/risk-control-panel";
import { FocusStarMenu } from "@/components/common/focus-star-menu";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  AuditLogItem,
  ComplianceCheckResult,
  CustomerGroupItem,
  RoleItem,
  ScopedOpportunitiesResponse,
  SensitiveWordItem,
  SystemTaskRunItem,
  UserItem,
} from "@/lib/api";

export default function AdminPage() {
  const { user, loading } = useAuth();

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [usersError, setUsersError] = useState("");
  const [groups, setGroups] = useState<CustomerGroupItem[]>([]);
  const [scopedOpps, setScopedOpps] = useState<ScopedOpportunitiesResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditError, setAuditError] = useState("");
  const [sensitiveWords, setSensitiveWords] = useState<SensitiveWordItem[]>([]);
  const [taskRuns, setTaskRuns] = useState<SystemTaskRunItem[]>([]);

  const [sampleText, setSampleText] = useState(
    "本方案草稿基于公开采购意向编制，我方保证中标并承诺最低价，拟附正式公文编号。"
  );
  const [checkResult, setCheckResult] = useState<ComplianceCheckResult | null>(null);

  const [newWord, setNewWord] = useState("");
  const [newHint, setNewHint] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [runningJob, setRunningJob] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setActionError("");

    const [rRes, gRes, oRes, swRes, trRes] = await Promise.allSettled([
      api.roles(),
      api.customerGroups(),
      api.scopedOpportunities(),
      api.sensitiveWords(),
      api.systemTaskRuns(),
    ]);

    if (rRes.status === "fulfilled") setRoles(rRes.value.data);
    if (gRes.status === "fulfilled") setGroups(gRes.value.data);
    if (oRes.status === "fulfilled") setScopedOpps(oRes.value.data);
    if (swRes.status === "fulfilled") setSensitiveWords(swRes.value.data);
    if (trRes.status === "fulfilled") setTaskRuns(trRes.value.data);

    try {
      const uRes = await api.users();
      setUsers(uRes.data);
      setUsersError("");
    } catch (err) {
      setUsers([]);
      setUsersError(err instanceof Error ? err.message : "无权查看用户列表");
    }

    try {
      const aRes = await api.auditLogs(30);
      setAuditLogs(aRes.data);
      setAuditError("");
    } catch (err) {
      setAuditLogs([]);
      setAuditError(err instanceof Error ? err.message : "无权查看审计日志");
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCheckText() {
    setActionError("");
    try {
      const res = await api.checkText(sampleText);
      setCheckResult(res.data);
      void loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "检测失败");
    }
  }

  async function handleAddSensitiveWord() {
    if (!newWord.trim()) return;
    setActionError("");
    setActionMessage("");
    try {
      await api.createSensitiveWord({
        word: newWord.trim(),
        category: "compliance",
        severity: "block",
        replacement_hint: newHint.trim() || "请修改为合规表述",
      });
      setNewWord("");
      setNewHint("");
      setActionMessage("敏感词已新增");
      void loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "新增敏感词失败");
    }
  }

  async function handleTriggerJob(job: "crawl" | "audit") {
    setRunningJob(job);
    setActionError("");
    setActionMessage("");
    try {
      const res =
        job === "crawl"
          ? await api.triggerAutoCrawl()
          : await api.triggerNightlyAiAudit();
      setActionMessage(res.data.summary);
      void loadAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "触发系统任务失败");
    } finally {
      setRunningJob(null);
    }
  }

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">正在加载认证状态...</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl py-12">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Lock className="h-5 w-5 text-slate-700" />
              请先登录以访问系统管理与权限审计
            </CardTitle>
            <CardDescription>
              登录后可切换 6 类角色验证集团单位商机隔离、敏感词拦截与夜间 AI 审计。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/login" />}>前往登录 / 一键切换 6 类角色</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            系统管理、权限与合规审计
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            当前登录：<strong>{user.display_name}</strong>（{user.role_names.join(" / ")} · 数据范围：
            <code>{user.data_scope}</code>）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新数据
          </Button>
          <Button size="sm" render={<Link href="/login" />}>
            切换角色验证权限
          </Button>
        </div>
      </div>

      {/* 顶部关键治理指标卡 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-slate-900">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-slate-500">当前可见集团单位</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{groups.length} 家</div>
            <p className="mt-1 text-xs text-slate-500">数据范围：{user.data_scope}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-slate-500">当前可见商机线索</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-900">{scopedOpps?.total ?? 0} 条</div>
            <p className="mt-1 text-xs text-slate-500">严格按集团单位与组织树隔离</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-slate-500">合规敏感词规则</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-800">{sensitiveWords.length} 条</div>
            <p className="mt-1 text-xs text-slate-500">覆盖承诺报价/涉密/隐私/公文号</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-slate-500">系统自动化任务记录</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-800">{taskRuns.length} 次</div>
            <p className="mt-1 text-xs text-slate-500">自动爬取 + 夜间 AI 项目审计</p>
          </CardContent>
        </Card>
      </div>

      {actionMessage && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          <AlertTitle>操作成功</AlertTitle>
          <AlertDescription>{actionMessage}</AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>权限或操作提示</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="scope" className="space-y-4">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="scope">角色权限与集团隔离</TabsTrigger>
          <TabsTrigger value="risk">风控中心</TabsTrigger>
          <TabsTrigger value="plugins">插件管理</TabsTrigger>
          <TabsTrigger value="users">用户账号卡片</TabsTrigger>
          <TabsTrigger value="jobs">系统自动爬取与夜间 AI 审计</TabsTrigger>
          <TabsTrigger value="compliance">敏感词与合规检测</TabsTrigger>
          <TabsTrigger value="audit">全流程审计记录</TabsTrigger>
        </TabsList>

        {/* Tab 1: 角色与数据隔离（全卡片） */}
        <TabsContent value="scope" className="space-y-5">
          <div>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
              <Building2 className="h-4 w-4" />
              当前账号可见集团单位（{groups.length}）
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {groups.map((g) => (
                <Card key={g.id} className="bg-white">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {g.group_code || "GROUP"}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        {g.region}
                      </Badge>
                    </div>
                    <CardTitle className="pt-1 text-sm">{g.name}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1 text-xs text-slate-600">
                    <div>行业：{g.industry}</div>
                    <div className="font-medium text-slate-900">
                      客户经理：{g.account_manager_name}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
              <FileSearch className="h-4 w-4" />
              当前账号可见商机预览（{scopedOpps?.total ?? 0}）
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              {(scopedOpps?.items ?? []).map((o) => (
                <Card key={o.id} className="border-l-4 border-l-blue-600">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant={o.priority === "P0" ? "default" : "secondary"}>
                        {o.priority}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        {o.region} · {o.industry}
                      </span>
                    </div>
                    <CardTitle className="flex items-center gap-1.5 pt-1 text-base">
                      <span className="min-w-0 flex-1 truncate">{o.name}</span>
                      <FocusStarMenu
                        entityType="opportunity"
                        entityId={o.id}
                        isFocused={o.is_focused}
                        focusRemainingDays={o.focus_remaining_days}
                        maxFocusDays={o.max_focus_days}
                        onUpdated={() => void loadAll()}
                      />
                    </CardTitle>
                    <CardDescription>{o.customer_name}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-blue-900">{o.budget_clue}</span>
                    <Badge variant="outline">{o.status}</Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold text-slate-700">
              6 类核心角色权限卡片
            </h3>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {roles.map((r) => (
                <Card key={r.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">{r.role_name}</CardTitle>
                      <Badge variant="outline">{r.data_scope}</Badge>
                    </div>
                    <CardDescription className="text-xs">{r.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-1">
                    {r.permissions.map((perm) => (
                      <Badge key={perm} variant="secondary" className="font-mono text-[10px]">
                        {perm}
                      </Badge>
                    ))}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* Tab: 风控中心 */}
        <TabsContent value="risk">
          <RiskControlPanel />
        </TabsContent>

        {/* Tab: 插件管理 */}
        <TabsContent value="plugins">
          <PluginManagerPanel />
        </TabsContent>

        {/* Tab 2: 用户管理（卡片） */}
        <TabsContent value="users">
          {usersError ? (
            <Alert>
              <Lock className="h-4 w-4" />
              <AlertTitle>访问受限</AlertTitle>
              <AlertDescription>{usersError}</AlertDescription>
            </Alert>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {users.map((u) => (
                <Card key={u.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <UserCircle2 className="h-5 w-5 text-slate-500" />
                        <CardTitle className="text-base">{u.display_name}</CardTitle>
                      </div>
                      <Badge variant={u.status === "active" ? "default" : "outline"}>
                        {u.status}
                      </Badge>
                    </div>
                    <CardDescription className="font-mono text-xs">
                      @{u.username} · {u.org_name || "总部"}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <Badge variant="secondary">{u.role_names.join(" / ")}</Badge>
                      <span className="text-slate-400">
                        {u.is_system_account ? "系统自动账号" : "业务账号"}
                      </span>
                    </div>
                    <div className="flex justify-end border-t border-border pt-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={async () => {
                          setActionError("");
                          setActionMessage("");
                          try {
                            const res = await api.issueActivationCode(u.id, 7);
                            setActionMessage(
                              `已为 ${u.display_name}（${u.username}）签发一次性激活码：${res.data.code}（使用一次即失效）`
                            );
                          } catch (err) {
                            setActionError(
                              err instanceof Error ? err.message : "签发激活码失败"
                            );
                          }
                        }}
                      >
                        签发一次性激活码
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 3: 系统自动任务（卡片） */}
        <TabsContent value="jobs" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Bot className="h-4 w-4" />
                  「系统」角色自动化任务控制台
                </CardTitle>
                <CardDescription>
                  支持手动触发自动爬取巡检与夜间 AI 项目审计
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={runningJob !== null}
                  onClick={() => void handleTriggerJob("crawl")}
                >
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  执行自动爬取巡检
                </Button>
                <Button
                  size="sm"
                  disabled={runningJob !== null}
                  onClick={() => void handleTriggerJob("audit")}
                >
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                  执行夜间 AI 项目审计
                </Button>
              </div>
            </CardHeader>
          </Card>

          <div className="grid gap-3 md:grid-cols-2">
            {taskRuns.length === 0 ? (
              <Card className="md:col-span-2">
                <CardContent className="p-8 text-center text-sm text-slate-500">
                  暂无执行记录，可点击上方按钮立即演练一次。
                </CardContent>
              </Card>
            ) : (
              taskRuns.map((run) => (
                <Card key={run.id} className="border-l-4 border-l-emerald-600">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm">
                        {run.task_type === "nightly_ai_audit"
                          ? "夜间 AI 项目审计"
                          : "自动爬取公开信息"}
                      </CardTitle>
                      <Badge className="bg-emerald-600 hover:bg-emerald-600">
                        {run.status}
                      </Badge>
                    </div>
                    <CardDescription className="font-mono text-xs">
                      执行账号：{run.triggered_by} ·{" "}
                      {run.started_at ? run.started_at.slice(0, 19).replace("T", " ") : ""}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-slate-700">
                    {run.summary}
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* Tab 4: 敏感词与合规检测 */}
        <TabsContent value="compliance" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">实时文本合规检测</CardTitle>
                <CardDescription>
                  用于解方经理提交方案/标书或报批草稿前的敏感词拦截校验
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea
                  rows={4}
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                />
                <Button size="sm" onClick={() => void handleCheckText()}>
                  执行合规检测
                </Button>
                {checkResult && (
                  <Alert variant={checkResult.blocked ? "destructive" : "default"}>
                    <AlertTitle>{checkResult.compliance_notice}</AlertTitle>
                    <AlertDescription className="mt-2 space-y-1">
                      {checkResult.matches.map((m) => (
                        <div key={m.id} className="text-xs">
                          · 命中 <strong>[{m.word}]</strong>（{m.severity}）：{m.replacement_hint}
                        </div>
                      ))}
                    </AlertDescription>
                  </Alert>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">敏感词库（{sensitiveWords.length}）</CardTitle>
                <CardDescription>系统管理员可动态新增阻断级敏感词</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2">
                  <Input
                    placeholder="新增敏感词"
                    value={newWord}
                    onChange={(e) => setNewWord(e.target.value)}
                  />
                  <Input
                    placeholder="修改建议提示"
                    value={newHint}
                    onChange={(e) => setNewHint(e.target.value)}
                  />
                  <Button size="sm" onClick={() => void handleAddSensitiveWord()}>
                    新增
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {sensitiveWords.map((w) => (
                    <Badge
                      key={w.id}
                      variant={w.severity === "block" ? "destructive" : "secondary"}
                    >
                      {w.word}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 5: 全流程审计记录（卡片） */}
        <TabsContent value="audit">
          {auditError ? (
            <Alert>
              <Lock className="h-4 w-4" />
              <AlertTitle>访问受限</AlertTitle>
              <AlertDescription>{auditError}</AlertDescription>
            </Alert>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {auditLogs.map((log) => (
                <Card key={log.id} className="bg-white">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {log.action}
                      </Badge>
                      <Badge
                        variant={log.result === "success" ? "secondary" : "destructive"}
                        className="text-[11px]"
                      >
                        {log.result}
                      </Badge>
                    </div>
                    <CardTitle className="pt-1 text-sm">
                      {log.username}{" "}
                      <span className="font-normal text-slate-500">
                        · {log.resource_type}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-1 font-mono text-slate-400">
                      <Clock className="h-3 w-3" />
                      {log.created_at ? log.created_at.slice(0, 19).replace("T", " ") : "-"}
                    </div>
                    <div className="truncate rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">
                      {JSON.stringify(log.detail)}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
