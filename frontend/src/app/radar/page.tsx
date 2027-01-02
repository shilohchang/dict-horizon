"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  ExternalLink,
  GitCompareArrows,
  Loader2,
  Lock,
  Play,
  Radar,
  RefreshCw,
  Sparkles,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { PluginQuickActionsBar } from "@/components/plugins/plugin-quick-actions-bar";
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
import { api, ScRadarItem, ScRadarStatusResponse } from "@/lib/api";

export default function RadarPage() {
  const { user, loading } = useAuth();
  const [status, setStatus] = useState<ScRadarStatusResponse | null>(null);
  const [items, setItems] = useState<ScRadarItem[]>([]);
  const [total, setTotal] = useState(0);

  const [crawlKeyword, setCrawlKeyword] = useState("");
  const [crawlDays, setCrawlDays] = useState("30");
  const [crawlLimit, setCrawlLimit] = useState("12");
  const [crawling, setCrawling] = useState(false);
  const [rematching, setRematching] = useState(false);

  const [searchQ, setSearchQ] = useState("");
  const [onlyMatched, setOnlyMatched] = useState(false);
  const [regionFilter, setRegionFilter] = useState("");

  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const [stRes, listRes] = await Promise.all([
        api.scRadarStatus(),
        api.scRadarItems({
          q: searchQ.trim() || undefined,
          only_matched: onlyMatched || undefined,
          region: regionFilter || undefined,
          page: 1,
          page_size: 40,
        }),
      ]);
      setStatus(stRes.data);
      setItems(listRes.data.items);
      setTotal(listRes.data.total);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载商机雷达数据失败");
    }
  }, [user, searchQ, onlyMatched, regionFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCrawlNow() {
    setErr("");
    setMsg("");
    setCrawling(true);
    try {
      const res = await api.scRadarCrawl({
        days_back: Number(crawlDays) || 30,
        max_items: Number(crawlLimit) || 12,
        keyword: crawlKeyword.trim(),
      });
      setMsg(res.data.summary);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "触发采集失败");
    } finally {
      setCrawling(false);
    }
  }

  async function handleRematch() {
    setErr("");
    setMsg("");
    setRematching(true);
    try {
      const res = await api.scRadarRematch();
      setMsg(
        `已完成全量商机比对：共核验 ${res.data.total_checked} 条公告，命中系统商机/项目 ${res.data.matched_count} 条`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "重新比对失败");
    } finally {
      setRematching(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问意向和招标公告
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Radar className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            意向和招标公告 · 四川省公共资源交易信息网（绵阳 S004）
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            每日定时拉取交易公告、逐条访问详情页抽取关键字段，并与系统已录入商机/项目自动比对
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PluginQuickActionsBar
            mountTarget="radar"
            onSuccess={(s) => {
              setMsg(s);
              void loadData();
            }}
            onError={(e) => setErr(e)}
          />
          <Button size="sm" variant="outline" onClick={() => void loadData()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新列表
          </Button>
        </div>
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

      {/* 顶部运行状态 KPI 卡片 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              每日定时采集调度
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold">
              {status?.scheduler.schedule_label || "每日 07:30 自动执行"}
            </div>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              下次：
              {status?.scheduler.next_run_at
                ? status.scheduler.next_run_at.slice(0, 16).replace("T", " ")
                : "-"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-slate-900 dark:border-l-slate-200">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              已采集入库项目公告
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{status?.total_stored ?? 0} 条</div>
            <p className="mt-1 text-xs text-muted-foreground">已自动去重并提取详情字段</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              比对命中系统商机/项目
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-600 dark:text-amber-400">
              {status?.matched_stored ?? 0} 条
            </div>
            <p className="mt-1 text-xs text-muted-foreground">按名称、招标人与编码自动匹配</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              最近一次采集
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-base font-semibold">
              {status?.last_run
                ? status.last_run.status === "success"
                  ? "执行成功"
                  : "执行异常"
                : "尚未执行"}
            </div>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {status?.last_run?.finished_at
                ? status.last_run.finished_at.slice(0, 19).replace("T", " ")
                : "点击下方按钮立即采集"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 手动触发采集与全量比对控制栏 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">手动触发采集与商机比对</CardTitle>
          <CardDescription className="text-xs">
            除每日 07:30 自动定时巡检外，可随时按关键词、回溯天数与条数立即抓取最新公告详情
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2.5">
            <Input
              className="h-9 w-56 text-xs"
              placeholder="可选关键词（如：智慧、信息化、平台）"
              value={crawlKeyword}
              onChange={(e) => setCrawlKeyword(e.target.value)}
            />
            <Select
              value={crawlDays}
              onValueChange={(v) => {
                if (v) setCrawlDays(v);
              }}
            >
              <SelectTrigger className="h-9 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">近 7 天</SelectItem>
                <SelectItem value="30">近 30 天</SelectItem>
                <SelectItem value="90">近 90 天</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={crawlLimit}
              onValueChange={(v) => {
                if (v) setCrawlLimit(v);
              }}
            >
              <SelectTrigger className="h-9 w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="6">抓取 6 条</SelectItem>
                <SelectItem value="12">抓取 12 条</SelectItem>
                <SelectItem value="24">抓取 24 条</SelectItem>
                <SelectItem value="48">抓取 48 条</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" disabled={crawling} onClick={() => void handleCrawlNow()}>
              {crawling ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="mr-1.5 h-3.5 w-3.5" />
              )}
              {crawling ? "正在逐条抓取详情..." : "立即采集并比对"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={rematching}
              onClick={() => void handleRematch()}
            >
              {rematching ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitCompareArrows className="mr-1.5 h-3.5 w-3.5" />
              )}
              重新比对全部商机
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 已采集项目筛选与卡片墙 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">
          已采集交易项目与比对结果（{total} 条）
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-52 text-xs"
            placeholder="筛选标题、招标人或中标单位..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <Button
            size="xs"
            variant={onlyMatched ? "default" : "outline"}
            onClick={() => setOnlyMatched((v) => !v)}
          >
            <Sparkles className="mr-1 h-3 w-3" />
            仅看命中商机
          </Button>
          <Input
            className="h-8 w-32 text-xs"
            placeholder="按区域筛选..."
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
          />
        </div>
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            暂无符合条件的采集记录，可点击上方「立即采集并比对」从四川省公共资源交易信息网拉取最新项目
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const ex = item.extracted || {};
            const hasMatch = item.matched_opportunities.length > 0;
            return (
              <Card
                key={item.id}
                className={`border-l-4 transition ${
                  hasMatch
                    ? "border-l-amber-500 ring-1 ring-amber-400/50"
                    : "border-l-blue-600"
                }`}
              >
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={hasMatch ? "default" : "secondary"} className="text-[11px]">
                        {ex.announcement_type || "交易公告"}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {item.region} · {item.industry}
                      </Badge>
                      {hasMatch && (
                        <Badge className="bg-amber-500 text-[11px] text-white">
                          命中系统商机
                        </Badge>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {item.published_at ? item.published_at.slice(0, 10) : "-"}
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-base leading-snug">{item.title}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-3 text-xs">
                  {/* 提取的关键信息 */}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg bg-muted/40 p-2.5">
                    <div>
                      <span className="text-muted-foreground">招标/采购人：</span>
                      <span className="font-medium">{ex.buyer_name || item.department || "-"}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">预算/控制价：</span>
                      <span className="font-semibold text-blue-700 dark:text-blue-300">
                        {ex.budget_wan != null
                          ? `${ex.budget_wan} 万元`
                          : ex.budget_text || "-"}
                      </span>
                    </div>
                    {ex.winner_name && (
                      <div>
                        <span className="text-muted-foreground">中标单位：</span>
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">
                          {ex.winner_name}
                        </span>
                      </div>
                    )}
                    {ex.win_wan != null && (
                      <div>
                        <span className="text-muted-foreground">中标金额：</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {ex.win_wan} 万元
                        </span>
                      </div>
                    )}
                    {ex.bid_open_time && (
                      <div className="col-span-2">
                        <span className="text-muted-foreground">开标/定标时间：</span>
                        <span>{ex.bid_open_time}</span>
                      </div>
                    )}
                  </div>

                  {/* 商机比对命中结果 */}
                  {hasMatch && (
                    <div className="space-y-1.5 rounded-lg border border-amber-400/50 bg-amber-50/70 p-2.5 dark:bg-amber-950/25">
                      <div className="flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
                        <GitCompareArrows className="h-3.5 w-3.5" />
                        比对命中的系统商机/项目
                      </div>
                      {item.matched_opportunities.map((m) => (
                        <div
                          key={`${m.entity_type}-${m.entity_id}`}
                          className="rounded-md bg-background/80 p-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">
                              [{m.entity_type === "project" ? "项目" : "商机"}] {m.name}
                            </span>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              匹配度 {m.match_score}%
                            </Badge>
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {m.customer_name} · {m.reasons.join("；")}
                          </div>
                          {m.alert_hint && (
                            <div className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              {m.alert_hint}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-[11px] text-muted-foreground">
                      来源：{ex.trading_source || "四川省公共资源交易信息网"}
                    </span>
                    <a
                      href={item.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      查看原文
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
