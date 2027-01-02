"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Database,
  Globe,
  Loader2,
  Lock,
  Newspaper,
  Play,
  Power,
  Puzzle,
  Radar,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Zap,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  api,
  CollectorPluginItem,
  CollectorPluginsListResponse,
} from "@/lib/api";

const LOGO_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  radar: Radar,
  newspaper: Newspaper,
  globe: Globe,
  database: Database,
  puzzle: Puzzle,
};

const LOGO_COLORS: Record<string, string> = {
  blue: "bg-blue-500/15 text-blue-600 ring-blue-500/25 dark:text-blue-400",
  emerald: "bg-emerald-500/15 text-emerald-600 ring-emerald-500/25 dark:text-emerald-400",
  violet: "bg-violet-500/15 text-violet-600 ring-violet-500/25 dark:text-violet-400",
  amber: "bg-amber-500/15 text-amber-600 ring-amber-500/25 dark:text-amber-400",
  rose: "bg-rose-500/15 text-rose-600 ring-rose-500/25 dark:text-rose-400",
};

const ACTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  refresh: RefreshCw,
  radar: Radar,
  newspaper: Newspaper,
  sparkles: Sparkles,
  play: Play,
};

const MOUNT_TARGET_LABEL: Record<string, string> = {
  radar: "意向和招标公告",
  signals: "行业动态",
  projects: "项目管理与份额",
  customers: "客户管理",
  global: "全局入口",
};

const SCHEDULE_PRESETS = [
  { label: "每日 07:30", value: "30 7 * * *" },
  { label: "每日 00:30", value: "30 0 * * *" },
  { label: "每 6 小时", value: "0 */6 * * *" },
  { label: "每 2 小时", value: "0 */2 * * *" },
  { label: "每小时", value: "0 * * * *" },
];

function PluginLogo({ logo, color }: { logo: string; color: string }) {
  if (logo && (logo.startsWith("http://") || logo.startsWith("https://") || logo.startsWith("/"))) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logo}
        alt="plugin logo"
        className="h-11 w-11 shrink-0 rounded-xl border border-border object-cover"
      />
    );
  }
  const Icon = LOGO_ICONS[logo] || Puzzle;
  const colorCls = LOGO_COLORS[color] || LOGO_COLORS.blue;
  return (
    <div
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${colorCls}`}
    >
      <Icon className="h-5 w-5" />
    </div>
  );
}

export default function PluginsPage() {
  const { user, loading } = useAuth();
  const [data, setData] = useState<CollectorPluginsListResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // 插件配置弹窗状态
  const [editingPlugin, setEditingPlugin] = useState<CollectorPluginItem | null>(null);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftSchedule, setDraftSchedule] = useState("30 7 * * *");
  const [draftScheduleEnabled, setDraftScheduleEnabled] = useState(true);
  const [draftConfig, setDraftConfig] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  const loadPlugins = useCallback(async () => {
    if (!user) return;
    setErr("");
    try {
      const res = await api.collectorPlugins();
      setData(res.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载插件列表失败");
    }
  }, [user]);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  async function handleScan() {
    setScanning(true);
    setErr("");
    setMsg("");
    try {
      const res = await api.scanCollectorPlugins();
      setMsg(
        `扫描完成：共加载 ${res.data.loaded_count} 个插件${
          res.data.error_count > 0 ? `，异常 ${res.data.error_count} 个` : ""
        }`
      );
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "扫描插件目录失败");
    } finally {
      setScanning(false);
    }
  }

  async function handleToggleEnabled(item: CollectorPluginItem) {
    setErr("");
    setMsg("");
    try {
      await api.updateCollectorPlugin(item.plugin_id, {
        is_enabled: !item.is_enabled,
      });
      setMsg(`已${item.is_enabled ? "停用" : "启用"}「${item.meta.name}」`);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "切换插件状态失败");
    }
  }

  async function handleRunQuickAction(plugin: CollectorPluginItem, actionId: string, label: string) {
    const key = `${plugin.plugin_id}:${actionId}`;
    setRunningKey(key);
    setErr("");
    setMsg("");
    try {
      const res = await api.runPluginQuickAction(plugin.plugin_id, actionId);
      setMsg(res.data.summary || `「${plugin.meta.name} · ${label}」执行完成`);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : `执行「${label}」失败`);
    } finally {
      setRunningKey(null);
    }
  }

  function openConfigDialog(item: CollectorPluginItem) {
    setEditingPlugin(item);
    setDraftEnabled(item.is_enabled);
    setDraftSchedule(item.schedule || item.meta.default_schedule || "30 7 * * *");
    setDraftScheduleEnabled(item.schedule_enabled ?? true);
    setDraftConfig({ ...(item.config || {}) });
  }

  async function handleSaveConfig() {
    if (!editingPlugin) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      await api.updateCollectorPlugin(editingPlugin.plugin_id, {
        is_enabled: draftEnabled,
        schedule: draftSchedule.trim() || editingPlugin.meta.default_schedule,
        schedule_enabled: draftScheduleEnabled,
        config: draftConfig,
      });
      setMsg(`已保存「${editingPlugin.meta.name}」配置与调度规则`);
      setEditingPlugin(null);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存配置失败");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  }
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问插件管理
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* 顶部标题与扫描按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Puzzle className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            插件管理
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            统一管理已接入的数据采集与能力扩展插件，支持快捷操作挂载、调度周期与参数配置
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={scanning}
            onClick={() => void handleScan()}
          >
            {scanning ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            重新扫描插件目录
          </Button>
        </div>
      </div>

      {/* 汇总 KPI 卡片 */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              已接入插件总数
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{data?.total_loaded ?? 0}</div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              当前启用中
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {data?.enabled_count ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-violet-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              对外快捷操作入口
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-violet-600 dark:text-violet-400">
              {(data?.items || []).reduce(
                (acc, item) => acc + (item.meta.quick_actions?.length || 0),
                0
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {msg && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      )}
      {err && (
        <Alert variant="destructive">
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      )}

      {/* 插件卡片墙 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(data?.items || []).map((item) => (
          <Card
            key={item.plugin_id}
            className="flex flex-col justify-between transition-shadow hover:shadow-md"
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <PluginLogo logo={item.meta.logo} color={item.meta.logo_color} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <CardTitle className="text-base">{item.meta.name}</CardTitle>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        v{item.meta.version}
                      </Badge>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {item.plugin_id}
                    </div>
                  </div>
                </div>
                <Badge
                  variant={item.is_enabled ? "default" : "secondary"}
                  className={
                    item.is_enabled
                      ? "bg-emerald-600 text-white hover:bg-emerald-600"
                      : ""
                  }
                >
                  {item.is_enabled ? "已启用" : "已停用"}
                </Badge>
              </div>
              <CardDescription className="mt-2.5 text-xs leading-relaxed">
                {item.meta.description}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3 pt-0">
              {/* 调度与最近运行状态 */}
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="font-medium text-foreground">调度：</span>
                <span className="font-mono text-muted-foreground">
                  {item.schedule_enabled
                    ? item.schedule || item.meta.default_schedule
                    : "已暂停自动调度"}
                </span>
                {item.last_run_at && (
                  <span className="ml-auto text-[11px] text-muted-foreground">
                    最近执行：{item.last_run_at.replace("T", " ").slice(0, 16)}
                  </span>
                )}
              </div>

              {/* 快捷操作能力入口 */}
              {item.meta.quick_actions && item.meta.quick_actions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                    <Zap className="h-3 w-3 text-amber-500" />
                    快捷操作
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {item.meta.quick_actions.map((qa) => {
                      const key = `${item.plugin_id}:${qa.action_id}`;
                      const Icon = ACTION_ICONS[qa.icon] || Play;
                      const busy = runningKey === key;
                      return (
                        <Button
                          key={qa.action_id}
                          size="xs"
                          variant="secondary"
                          disabled={!item.is_enabled || runningKey !== null}
                          title={qa.description}
                          onClick={() =>
                            void handleRunQuickAction(item, qa.action_id, qa.label)
                          }
                        >
                          {busy ? (
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                          ) : (
                            <Icon className="mr-1 h-3 w-3" />
                          )}
                          {qa.label}
                          {qa.mount_target && (
                            <span className="ml-1.5 rounded bg-background/70 px-1 text-[10px] text-muted-foreground">
                              {MOUNT_TARGET_LABEL[qa.mount_target] || qa.mount_target}
                            </span>
                          )}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              )}

              {item.last_summary && (
                <div className="truncate text-[11px] text-muted-foreground" title={item.last_summary}>
                  最近结果：{item.last_summary}
                </div>
              )}
            </CardContent>

            <CardFooter className="flex items-center justify-between border-t border-border/60 pt-3">
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void handleToggleEnabled(item)}
              >
                <Power className="mr-1 h-3.5 w-3.5" />
                {item.is_enabled ? "停用" : "启用"}
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() => openConfigDialog(item)}
              >
                <Settings2 className="mr-1 h-3.5 w-3.5" />
                配置参数
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>

      {/* 重写后的插件配置参数弹窗 */}
      <Dialog
        open={Boolean(editingPlugin)}
        onOpenChange={(open) => {
          if (!open) setEditingPlugin(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          {editingPlugin && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <PluginLogo
                    logo={editingPlugin.meta.logo}
                    color={editingPlugin.meta.logo_color}
                  />
                  <div>
                    <DialogTitle className="text-base">
                      {editingPlugin.meta.name} · 配置参数
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                      {editingPlugin.plugin_id} · v{editingPlugin.meta.version}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="app-scroll max-h-[62vh] space-y-4 overflow-y-auto pr-1 text-xs">
                {/* 1. 基础开关 */}
                <div className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div>
                    <div className="font-medium text-foreground">启用插件</div>
                    <div className="text-[11px] text-muted-foreground">
                      停用后将暂停自动调度并隐藏对外挂载的快捷操作入口
                    </div>
                  </div>
                  <Checkbox
                    checked={draftEnabled}
                    onCheckedChange={(v) => setDraftEnabled(Boolean(v))}
                  />
                </div>

                {/* 2. 调度配置 */}
                <div className="space-y-2.5 rounded-lg border border-border p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <Clock className="h-3.5 w-3.5 text-blue-600" />
                      调度设置
                    </div>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                      <Checkbox
                        checked={draftScheduleEnabled}
                        onCheckedChange={(v) => setDraftScheduleEnabled(Boolean(v))}
                      />
                      <span>开启自动调度</span>
                    </label>
                  </div>
                  <Input
                    className="h-8 font-mono text-xs"
                    disabled={!draftScheduleEnabled}
                    value={draftSchedule}
                    onChange={(e) => setDraftSchedule(e.target.value)}
                    placeholder="分 时 日 月 周，例如 30 7 * * *"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {SCHEDULE_PRESETS.map((p) => (
                      <Button
                        key={p.value}
                        type="button"
                        size="xs"
                        variant={draftSchedule === p.value ? "default" : "outline"}
                        disabled={!draftScheduleEnabled}
                        onClick={() => setDraftSchedule(p.value)}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* 3. 动态配置参数表单 */}
                <div className="space-y-3">
                  <div className="font-medium text-foreground">运行参数</div>
                  {editingPlugin.meta.config_schema.map((field) => {
                    const val = draftConfig[field.key] ?? field.default;
                    return (
                      <div key={field.key} className="space-y-1">
                        <label className="block font-medium text-foreground">
                          {field.label}
                        </label>
                        {field.field_type === "boolean" ? (
                          <label className="flex items-center gap-2">
                            <Checkbox
                              checked={Boolean(val)}
                              onCheckedChange={(v) =>
                                setDraftConfig((prev) => ({
                                  ...prev,
                                  [field.key]: Boolean(v),
                                }))
                              }
                            />
                            <span className="text-muted-foreground">
                              {field.description}
                            </span>
                          </label>
                        ) : field.field_type === "select" && field.options?.length ? (
                          <Select
                            value={String(val ?? "")}
                            onValueChange={(v) =>
                              setDraftConfig((prev) => ({ ...prev, [field.key]: v }))
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {field.options.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {opt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            type={field.field_type === "number" ? "number" : "text"}
                            className="h-8 text-xs"
                            placeholder={field.placeholder || ""}
                            value={String(val ?? "")}
                            onChange={(e) =>
                              setDraftConfig((prev) => ({
                                ...prev,
                                [field.key]:
                                  field.field_type === "number"
                                    ? Number(e.target.value)
                                    : e.target.value,
                              }))
                            }
                          />
                        )}
                        {field.field_type !== "boolean" && field.description && (
                          <p className="text-[11px] text-muted-foreground">
                            {field.description}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingPlugin(null)}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleSaveConfig()}
                >
                  {saving ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  保存配置
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
