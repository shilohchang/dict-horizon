"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Flame, Lock, Sparkles, TrendingUp } from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnalyticsOverviewResponse, api } from "@/lib/api";

const NL_PRESETS = [
  "按季度统计2026年全部收入和份额，排除忽略项目",
  "按月度统计数字政府行业项目情况",
  "按年度汇总并包含忽略项目重新计算市公司得分",
  "统计 500 万以上重点大项目储备",
];

export default function ReportsAnalyticsPage() {
  const { user, loading } = useAuth();
  const [nlQuery, setNlQuery] = useState("");
  const [data, setData] = useState<AnalyticsOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const runAnalytics = useCallback(
    async (queryText: string) => {
      if (!user) return;
      setBusy(true);
      setError("");
      try {
        const res = await api.analyticsOverview({ nl_query: queryText });
        setData(res.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "加载数据分析失败");
      } finally {
        setBusy(false);
      }
    },
    [user]
  );

  useEffect(() => {
    void runAnalytics("");
  }, [runAnalytics]);

  if (loading) return <div className="p-8 text-sm text-slate-500">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问数据分析中心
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
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
          数据分析与智能口径引擎
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          月/季/年收入汇总、大项目潜力分析与自然语言统计口径
        </p>
      </div>

      {/* 自然语言统计口径调整栏 */}
      <Card className="border-blue-200 bg-blue-50/40">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base text-blue-950">
            <Sparkles className="h-4 w-4 text-blue-700" />
            自然语言识别调整统计口径
          </CardTitle>
          <CardDescription>
            用自然语言指定区域、行业、月/季/年粒度、金额门槛或是否包含“忽略”项目，系统自动解析并重算
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input
              className="bg-white"
              placeholder="例如：按季度统计 800 万以上大项目并排除忽略..."
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void runAnalytics(nlQuery);
              }}
            />
            <Button disabled={busy} onClick={() => void runAnalytics(nlQuery)}>
              {busy ? "解析重算中..." : "应用口径"}
            </Button>
            {nlQuery && (
              <Button
                variant="outline"
                onClick={() => {
                  setNlQuery("");
                  void runAnalytics("");
                }}
              >
                重置
              </Button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {NL_PRESETS.map((preset) => (
              <Button
                key={preset}
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setNlQuery(preset);
                  void runAnalytics(preset);
                }}
                className="rounded-full text-xs"
              >
                {preset}
              </Button>
            ))}
          </div>

          {data && data.effective_criteria.applied_rules.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs font-medium text-slate-600">已识别口径：</span>
              {data.effective_criteria.applied_rules.map((rule) => (
                <Badge key={rule} variant="secondary">
                  {rule}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {data && (
        <>
          {/* 口径内核心指标卡 */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-l-4 border-l-emerald-600">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">口径内中标收入</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-emerald-700">
                  {data.share_summary.amounts_wan.won}{" "}
                  <span className="text-sm font-normal">万</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  匹配项目 {data.matched_project_count} 个
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-blue-600">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">口径内在途商机</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-blue-700">
                  {data.share_summary.amounts_wan.in_progress}{" "}
                  <span className="text-sm font-normal">万</span>
                </div>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-slate-900">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">数量 / 金额份额</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-900">
                  {data.share_summary.shares.count_share_pct}% /{" "}
                  {data.share_summary.shares.amount_share_pct}%
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  有效竞争盘 {data.share_summary.counts.effective_market_count} 项
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-amber-500 bg-amber-50/40">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-amber-900">市公司口径得分</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-amber-900">
                  {data.share_summary.city_scoring.computed_score}{" "}
                  <span className="text-sm font-normal">分</span>
                </div>
                <p className="mt-1 text-xs text-amber-800">
                  {data.effective_criteria.exclude_ignored ? "已剔除忽略项" : "含忽略项"}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* 月度 / 季度 / 年度收入卡片网格 */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <TrendingUp className="h-4 w-4 text-emerald-700" />
              收入情况汇总卡片（月度 / 季度 / 年度）
            </div>
            <Tabs
              defaultValue={data.effective_criteria.granularity || "monthly"}
              key={data.effective_criteria.granularity}
            >
              <TabsList>
                <TabsTrigger value="monthly">月度汇总</TabsTrigger>
                <TabsTrigger value="quarterly">季度汇总</TabsTrigger>
                <TabsTrigger value="yearly">年度汇总</TabsTrigger>
              </TabsList>

              {(["monthly", "quarterly", "yearly"] as const).map((gran) => {
                const rows = data.revenue_summary[gran];
                return (
                  <TabsContent key={gran} value={gran} className="mt-3">
                    {rows.length === 0 ? (
                      <Card>
                        <CardContent className="p-8 text-center text-sm text-slate-500">
                          当前统计口径下暂无项目数据
                        </CardContent>
                      </Card>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {rows.map((row) => {
                          const total = row.won_wan + row.pipeline_wan + row.lost_wan || 1;
                          const wonPct = Math.round((row.won_wan / total) * 100);
                          return (
                            <Card key={row.period} className="bg-white">
                              <CardHeader className="pb-2">
                                <div className="flex items-center justify-between">
                                  <Badge variant="outline" className="font-mono text-xs">
                                    {row.period}
                                  </Badge>
                                  <span className="text-xs text-slate-500">
                                    中标占比 {wonPct}%
                                  </span>
                                </div>
                              </CardHeader>
                              <CardContent className="space-y-3">
                                <div>
                                  <div className="text-xs text-slate-500">中标收入</div>
                                  <div className="text-2xl font-bold text-emerald-700">
                                    {row.won_wan}{" "}
                                    <span className="text-xs font-normal">万元</span>
                                  </div>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className="h-full bg-emerald-600"
                                    style={{ width: `${wonPct}%` }}
                                  />
                                </div>
                                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-xs">
                                  <div>
                                    <span className="text-slate-400">在途储备：</span>
                                    <span className="font-semibold text-blue-700">
                                      {row.pipeline_wan} 万
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">丢标他网：</span>
                                    <span className="font-semibold text-rose-600">
                                      {row.lost_wan} 万
                                    </span>
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </div>
                    )}
                  </TabsContent>
                );
              })}
            </Tabs>
          </div>

          {/* 客户爆出大项目可能性卡片网格 */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Flame className="h-4 w-4 text-amber-600" />
              客户爆出大项目可能性分析（Top 潜力卡片）
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {data.big_project_insights.map((ins) => (
                <Card
                  key={ins.customer_id}
                  className={`border-l-4 ${
                    ins.propensity_score >= 85
                      ? "border-l-amber-500"
                      : ins.propensity_score >= 70
                        ? "border-l-blue-600"
                        : "border-l-slate-400"
                  }`}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-base">{ins.customer_name}</CardTitle>
                        <CardDescription className="text-xs">
                          {ins.region} · {ins.industry} · 13N 联系人 {ins.contact_count} 位
                        </CardDescription>
                      </div>
                      <div className="text-right">
                        <div className="text-2xl font-bold text-amber-700">
                          {ins.propensity_score}
                          <span className="text-xs font-normal"> 分</span>
                        </div>
                        <Badge
                          className={
                            ins.propensity_score >= 85
                              ? "bg-amber-600 text-white"
                              : ins.propensity_score >= 70
                                ? "bg-blue-600 text-white"
                                : "bg-slate-600 text-white"
                          }
                        >
                          可能性：{ins.propensity_level}
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={
                          ins.propensity_score >= 85
                            ? "h-full bg-amber-500"
                            : "h-full bg-blue-600"
                        }
                        style={{ width: `${ins.propensity_score}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded bg-slate-50 px-2.5 py-1.5">
                        <span className="text-slate-500">历史中标：</span>
                        <span className="font-semibold text-slate-900">
                          {ins.won_amount_wan} 万
                        </span>
                      </div>
                      <div className="rounded bg-slate-50 px-2.5 py-1.5">
                        <span className="text-slate-500">在途大单：</span>
                        <span className="font-semibold text-blue-700">
                          {ins.active_pipeline_wan} 万
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {ins.drivers.map((d) => (
                        <Badge key={d} variant="outline" className="text-[11px] font-normal">
                          {d}
                        </Badge>
                      ))}
                    </div>

                    <div className="rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-900">
                      <strong>行动建议：</strong>
                      {ins.recommended_action}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
