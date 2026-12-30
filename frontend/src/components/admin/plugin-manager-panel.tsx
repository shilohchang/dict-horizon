"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FolderSearch,
  Loader2,
  Play,
  Plug,
  Power,
  Save,
  ShieldAlert,
} from "lucide-react";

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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  api,
  CollectorPluginItem,
  CollectorPluginsListResponse,
} from "@/lib/api";

export function PluginManagerPanel() {
  const [data, setData] = useState<CollectorPluginsListResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [scanning, setScanning] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadPlugins = useCallback(async () => {
    try {
      const res = await api.collectorPlugins();
      setData(res.data);
      const nextDrafts: Record<string, Record<string, unknown>> = {};
      for (const item of res.data.items) {
        nextDrafts[item.plugin_id] = { ...(item.config || {}) };
      }
      setDrafts(nextDrafts);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载插件列表失败");
    }
  }, []);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  async function handleScan() {
    setErr("");
    setMsg("");
    setScanning(true);
    try {
      const res = await api.scanCollectorPlugins();
      setMsg(
        `目录扫描完成：共加载 ${res.data.loaded_count} 个合规采集器插件` +
          (res.data.error_count > 0 ? `（${res.data.error_count} 个文件加载异常）` : "")
      );
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "扫描插件目录失败");
    } finally {
      setScanning(false);
    }
  }

  async function handleToggleEnable(item: CollectorPluginItem) {
    setErr("");
    setMsg("");
    setSavingId(item.plugin_id);
    try {
      await api.updateCollectorPlugin(item.plugin_id, {
        is_enabled: !item.is_enabled,
      });
      setMsg(`插件「${item.meta.name}」已${item.is_enabled ? "停用" : "启用"}`);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "切换插件状态失败");
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveConfig(item: CollectorPluginItem) {
    setErr("");
    setMsg("");
    setSavingId(item.plugin_id);
    try {
      const rawCfg = drafts[item.plugin_id] || {};
      const typedCfg: Record<string, unknown> = {};
      for (const f of item.meta.config_schema) {
        const val = rawCfg[f.key];
        if (f.field_type === "number") {
          typedCfg[f.key] = Number(val ?? f.default);
        } else if (f.field_type === "boolean") {
          typedCfg[f.key] = Boolean(val);
        } else {
          typedCfg[f.key] = String(val ?? "");
        }
      }
      await api.updateCollectorPlugin(item.plugin_id, { config: typedCfg });
      setMsg(`插件「${item.meta.name}」参数配置已保存`);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存插件配置失败");
    } finally {
      setSavingId(null);
    }
  }

  async function handleRunPlugin(item: CollectorPluginItem) {
    setErr("");
    setMsg("");
    setRunningId(item.plugin_id);
    try {
      const rawCfg = drafts[item.plugin_id] || item.config || {};
      const res = await api.runCollectorPlugin(item.plugin_id, rawCfg);
      setMsg(res.data.summary);
      await loadPlugins();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "运行插件失败");
    } finally {
      setRunningId(null);
    }
  }

  function updateField(pluginId: string, key: string, value: unknown) {
    setDrafts((prev) => ({
      ...prev,
      [pluginId]: {
        ...(prev[pluginId] || {}),
        [key]: value,
      },
    }));
  }

  return (
    <div className="space-y-4">
      {/* 目录概览与热扫描工具栏 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Plug className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                采集器插件管理（热扫描自动接入）
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                将符合 <code>BaseCollectorPlugin</code> 规范的 <code>.py</code> 文件放入指定目录，点击扫描即可自动发现、配置并纳入每日定时调度。
              </CardDescription>
            </div>
            <Button size="sm" disabled={scanning} onClick={() => void handleScan()}>
              {scanning ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderSearch className="mr-1.5 h-3.5 w-3.5" />
              )}
              {scanning ? "正在扫描..." : "重新扫描插件目录"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">后端插件目录：</span>
            <code className="rounded bg-muted px-2 py-0.5 font-mono text-[11px]">
              {data?.plugins_dir || "backend/app/plugins/collectors"}
            </code>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">已加载 {data?.total_loaded ?? 0} 个</Badge>
            <Badge variant="outline">已启用 {data?.enabled_count ?? 0} 个</Badge>
          </div>
        </CardContent>
      </Card>

      {msg && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>操作成功</AlertTitle>
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      )}

      {err && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>插件操作异常</AlertTitle>
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      )}

      {data && data.file_errors.length > 0 && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>部分插件文件加载失败（{data.file_errors.length}）</AlertTitle>
          <AlertDescription className="space-y-1 text-xs">
            {data.file_errors.map((fe) => (
              <div key={fe.file_name}>
                <code>{fe.file_name}</code>：{fe.error}
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {/* 已发现插件卡片列表 */}
      <div className="grid gap-4 lg:grid-cols-2">
        {(data?.items || []).map((item) => {
          const cfg = drafts[item.plugin_id] || item.config || {};
          const isSaving = savingId === item.plugin_id;
          const isRunning = runningId === item.plugin_id;

          return (
            <Card
              key={item.plugin_id}
              className={`border-l-4 ${
                item.is_enabled ? "border-l-emerald-600" : "border-l-slate-400 opacity-80"
              }`}
            >
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {item.plugin_id}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">
                      v{item.meta.version}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {item.meta.source_type}
                    </Badge>
                  </div>
                  <Button
                    size="xs"
                    variant={item.is_enabled ? "default" : "outline"}
                    disabled={isSaving}
                    onClick={() => void handleToggleEnable(item)}
                  >
                    <Power className="mr-1 h-3 w-3" />
                    {item.is_enabled ? "已启用" : "已停用"}
                  </Button>
                </div>
                <CardTitle className="pt-1 text-base">{item.meta.name}</CardTitle>
                <CardDescription className="text-xs">
                  {item.meta.description} · 文件：<code>{item.file_name}</code>
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                {/* 动态渲染插件配置表单 */}
                {item.meta.config_schema.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                    <div className="font-semibold text-foreground">插件参数配置</div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {item.meta.config_schema.map((field) => (
                        <div
                          key={field.key}
                          className={
                            field.field_type === "string" && field.key === "keyword"
                              ? "sm:col-span-2"
                              : ""
                          }
                        >
                          {field.field_type === "boolean" ? (
                            <label className="flex cursor-pointer items-center gap-2 pt-1">
                              <Checkbox
                                checked={Boolean(cfg[field.key])}
                                onCheckedChange={(checked) =>
                                  updateField(item.plugin_id, field.key, Boolean(checked))
                                }
                              />
                              <span>{field.label}</span>
                            </label>
                          ) : (
                            <>
                              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                                {field.label}
                              </label>
                              <Input
                                className="h-8 bg-background text-xs"
                                type={field.field_type === "number" ? "number" : "text"}
                                value={String(cfg[field.key] ?? "")}
                                placeholder={field.description}
                                onChange={(e) =>
                                  updateField(item.plugin_id, field.key, e.target.value)
                                }
                              />
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {item.last_summary && (
                  <div className="rounded-md bg-muted/40 p-2 text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground">最近运行：</span>
                    {item.last_summary}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    调度：{item.meta.default_schedule}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={isSaving}
                      onClick={() => void handleSaveConfig(item)}
                    >
                      <Save className="mr-1 h-3 w-3" />
                      保存配置
                    </Button>
                    <Button
                      size="xs"
                      disabled={isRunning}
                      onClick={() => void handleRunPlugin(item)}
                    >
                      {isRunning ? (
                        <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                      ) : (
                        <Play className="mr-1 h-3 w-3" />
                      )}
                      {isRunning ? "采集中..." : "立即运行"}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
