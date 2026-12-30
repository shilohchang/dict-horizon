"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Cpu,
  Fingerprint,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, RiskOverviewResponse } from "@/lib/api";

const TRIGGERABLE_RULES = [
  { code: "overseas_ip", label: "海外 IP 登录（直封）" },
  { code: "remote_login", label: "异地登录异常（直封）" },
  { code: "non_cmcc_network", label: "非移动网络登录（直封）" },
  { code: "suspected_crawler", label: "疑似爬虫（直封）" },
  { code: "suspected_ai_assistant", label: "疑似 AI 助手（直封）" },
  { code: "auto_clicker", label: "鼠标点击器操作（直封）" },
];

export function RiskControlPanel() {
  const [data, setData] = useState<RiskOverviewResponse | null>(null);
  const [pawCfg, setPawCfg] = useState<{ enabled: boolean; bits: number; worker_type: string }>({
    enabled: true,
    bits: 16,
    worker_type: "wasm",
  });
  const [selectedRule, setSelectedRule] = useState("overseas_ip");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadOverview = useCallback(async () => {
    try {
      const [res, pawRes] = await Promise.all([api.riskOverview(), api.pawConfig()]);
      setData(res.data);
      setPawCfg({
        enabled: pawRes.data.enabled,
        bits: pawRes.data.bits,
        worker_type: pawRes.data.worker_type,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载风控中心失败");
    }
  }, []);

  async function handleUpdatePaw(next: Partial<{ enabled: boolean; bits: number; worker_type: string }>) {
    setErr("");
    setMsg("");
    try {
      const res = await api.updatePawConfig(next);
      setPawCfg({
        enabled: res.data.enabled,
        bits: res.data.bits,
        worker_type: res.data.worker_type,
      });
      setMsg(
        `CatPaw PoW 护盾已更新：${res.data.enabled ? "已开启" : "已关闭"} · 难度 ${res.data.bits}-bit · 引擎 ${res.data.worker_type}`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "更新 CatPaw 配置失败");
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  async function handleToggleAutoBan() {
    const next = !(data?.summary.auto_ban_enabled ?? false);
    setErr("");
    setMsg("");
    try {
      await api.updateRiskSettings(next);
      setMsg(next ? "自动封号机制已开启" : "自动封号机制已关闭（仅记录扣分告警，不自动封号）");
      await loadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "切换自动封号开关失败");
    }
  }

  async function handleUnban(userId: number, username: string) {
    setErr("");
    setMsg("");
    setBusyId(userId);
    try {
      await api.unbanRiskUser(userId, true);
      setMsg(`账号 ${username} 已解封，风控分恢复至 100 分，关联设备/IP 黑名单已解除`);
      await loadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "解封失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTrigger(userId: number, username: string) {
    setErr("");
    setMsg("");
    setBusyId(userId);
    try {
      const res = await api.triggerRiskRule(userId, {
        rule_code: selectedRule,
        note: "管理员风控处置/演练",
      });
      setMsg(
        `已对账号 ${username} 触发风控规则（当前得分 ${res.data.risk_score}，状态：${
          res.data.banned ? "已封禁" : "扣分预警"
        }）`
      );
      await loadOverview();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "触发风控处置失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* 顶部风控概览指标卡 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-rose-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">已封禁账号</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-rose-600">
              {data?.summary.banned_users ?? 0} 个
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              封禁阈值 ≤ {data?.summary.ban_threshold ?? 40} 分或命中高危直封规则
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">扣分预警账号</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-600">
              {data?.summary.warning_users ?? 0} 个
            </div>
            <p className="mt-1 text-xs text-muted-foreground">含关联封禁电脑/IP 连带扣分账号</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-slate-900 dark:border-l-slate-200">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">封禁设备 / IP 黑名单</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {data?.summary.active_banned_fingerprints ?? 0} 条
            </div>
            <p className="mt-1 text-xs text-muted-foreground">其他账号使用同设备/IP 登录自动扣分</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">风控拦截事件</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-600">
              {data?.summary.recent_events_count ?? 0} 条
            </div>
            <p className="mt-1 text-xs text-muted-foreground">全量写入风控事件与审计日志</p>
          </CardContent>
        </Card>
      </div>

      {msg && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>风控操作成功</AlertTitle>
          <AlertDescription>{msg}</AlertDescription>
        </Alert>
      )}
      {err && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>操作失败</AlertTitle>
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      )}

      {/* CatPaw WASM PoW 安全护盾配置 */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Cpu className="h-4 w-4 text-blue-600" />
                CatPaw (WASM PoW) 登录防护机制
              </CardTitle>
              <CardDescription className="text-xs">
                基于 WebAssembly 多线程 SHA-256 前导零工作量证明，自动拦截低成本爬虫与登录爆破脚本
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={String(pawCfg.bits)}
                onValueChange={(v) => {
                  if (v) void handleUpdatePaw({ bits: Number(v) });
                }}
              >
                <SelectTrigger size="sm" className="h-8 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="12">12-bit（极速）</SelectItem>
                  <SelectItem value="14">14-bit（轻量）</SelectItem>
                  <SelectItem value="16">16-bit（标准）</SelectItem>
                  <SelectItem value="18">18-bit（高强）</SelectItem>
                  <SelectItem value="20">20-bit（严格）</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant={pawCfg.enabled ? "default" : "outline"}
                onClick={() => void handleUpdatePaw({ enabled: !pawCfg.enabled })}
              >
                {pawCfg.enabled ? "护盾已开启" : "护盾已关闭"}
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* 账号风控得分卡片墙 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-blue-600" />
                账号风控得分档案（默认 100 分）
              </CardTitle>
              <CardDescription className="text-xs">
                监测异地登录、海外 IP、非移动网络、疑似爬虫、疑似 AI 助手与鼠标点击器；封禁账号认证后显示 <code>Your orgnazition has been disabled.</code>
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="xs"
                variant={data?.summary.auto_ban_enabled ? "destructive" : "outline"}
                onClick={() => void handleToggleAutoBan()}
              >
                {data?.summary.auto_ban_enabled ? "自动封号：已开启" : "自动封号：已关闭"}
              </Button>
              <Select
                value={selectedRule}
                onValueChange={(v) => {
                  if (v) setSelectedRule(v);
                }}
              >
                <SelectTrigger size="sm" className="w-52 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIGGERABLE_RULES.map((r) => (
                    <SelectItem key={r.code} value={r.code}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="xs" variant="outline" onClick={() => void loadOverview()}>
                <RefreshCw className="mr-1 h-3 w-3" />
                刷新
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(data?.profiles || []).slice(0, 18).map((p) => {
              const isBanned = p.status === "disabled";
              const isWarning = !isBanned && p.risk_score < 100;
              return (
                <div
                  key={p.user_id}
                  className={`rounded-lg border p-3 text-xs ${
                    isBanned
                      ? "border-rose-500/60 bg-rose-500/10"
                      : isWarning
                        ? "border-amber-500/60 bg-amber-500/10"
                        : "border-border bg-card"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{p.display_name}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {p.username}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`font-mono text-lg font-bold ${
                          isBanned
                            ? "text-rose-600"
                            : isWarning
                              ? "text-amber-600"
                              : "text-emerald-600"
                        }`}
                      >
                        {p.risk_score}分
                      </div>
                      <Badge
                        variant={isBanned ? "destructive" : "outline"}
                        className="text-[10px]"
                      >
                        {isBanned ? "已封禁" : isWarning ? "已扣分" : "正常"}
                      </Badge>
                    </div>
                  </div>

                  {p.ban_reason && (
                    <div className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      封禁原因：{p.ban_reason}
                    </div>
                  )}
                  <div className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
                    <div>
                      最近 IP：{p.last_login_ip || "-"}
                      {p.last_login_region ? ` · ${p.last_login_region}` : ""}
                    </div>
                    <div className="truncate">
                      设备指纹：{p.last_device_fp || "-"}
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-border/70 pt-2">
                    {isBanned ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busyId === p.user_id}
                        onClick={() => void handleUnban(p.user_id, p.username)}
                      >
                        <Unlock className="mr-1 h-3 w-3" />
                        解封并恢复 100 分
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busyId === p.user_id}
                        onClick={() => void handleTrigger(p.user_id, p.username)}
                      >
                        <Ban className="mr-1 h-3 w-3" />
                        风控处置
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 封禁设备/IP 黑名单 + 最近风控事件 */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Fingerprint className="h-4 w-4 text-rose-600" />
              封禁设备与 IP 黑名单（跨账号连带扣分）
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(data?.banned_fingerprints || []).length === 0 ? (
              <div className="py-6 text-center text-muted-foreground">暂无封禁设备或 IP 记录</div>
            ) : (
              (data?.banned_fingerprints || []).map((fp) => (
                <div
                  key={fp.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border p-2"
                >
                  <div className="min-w-0">
                    <Badge variant="outline" className="mr-1.5 font-mono text-[10px]">
                      {fp.fp_type === "device" ? "设备指纹" : "IP地址"}
                    </Badge>
                    <span className="font-mono text-[11px]">{fp.fp_value}</span>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      来源封禁账号：{fp.source_username} · {fp.reason}
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              近期风控扣分与封号事件
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {(data?.events || []).length === 0 ? (
              <div className="py-6 text-center text-muted-foreground">暂无异常风控事件</div>
            ) : (
              (data?.events || []).slice(0, 12).map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-md border border-border p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {ev.username} · {ev.rule_name}
                    </span>
                    <Badge
                      variant={ev.action_taken === "ban" ? "destructive" : "secondary"}
                      className="font-mono text-[10px]"
                    >
                      {ev.score_delta} → {ev.score_after}分
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    IP: {ev.client_ip || "-"} · 设备: {ev.device_fp || "-"} ·{" "}
                    {ev.created_at ? ev.created_at.slice(0, 19).replace("T", " ") : ""}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
