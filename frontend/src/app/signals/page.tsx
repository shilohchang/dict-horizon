"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  ExternalLink,
  Lightbulb,
  Loader2,
  Lock,
  Newspaper,
  Play,
  RefreshCw,
  Sparkles,
  Target,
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
import { api, IndustryNewsItem } from "@/lib/api";

export default function SignalsPage() {
  const { user, loading } = useAuth();
  const [items, setItems] = useState<IndustryNewsItem[]>([]);
  const [total, setTotal] = useState(0);
  const [highValueCount, setHighValueCount] = useState(0);
  const [orgsTotal, setOrgsTotal] = useState(0);
  const [industries, setIndustries] = useState<string[]>([]);

  const [crawlKeyword, setCrawlKeyword] = useState("");
  const [crawlLimit, setCrawlLimit] = useState("15");
  const [crawling, setCrawling] = useState(false);

  const [searchQ, setSearchQ] = useState("");
  const [industryFilter, setIndustryFilter] = useState("");
  const [onlyHighValue, setOnlyHighValue] = useState(false);

  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadNews = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.industryNews({
        q: searchQ.trim() || undefined,
        industry: industryFilter || undefined,
        only_high_value: onlyHighValue || undefined,
        page: 1,
        page_size: 40,
      });
      setItems(res.data.items);
      setTotal(res.data.total);
      setHighValueCount(res.data.high_value_count);
      setOrgsTotal(res.data.orgs_extracted_total);
      setIndustries(res.data.industries);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载行业动态失败");
    }
  }, [user, searchQ, industryFilter, onlyHighValue]);

  useEffect(() => {
    void loadNews();
  }, [loadNews]);

  async function handleCrawlNow() {
    setErr("");
    setMsg("");
    setCrawling(true);
    try {
      const res = await api.crawlIndustryNews({
        keyword: crawlKeyword.trim(),
        max_items: Number(crawlLimit) || 15,
      });
      setMsg(res.data.summary);
      await loadNews();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "抓取绵阳新闻失败");
    } finally {
      setCrawling(false);
    }
  }

  if (loading) return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问行业动态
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
            <Newspaper className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            行业动态 · 绵阳新闻与 DICT 商机业务推荐
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            抓取腾讯新闻绵阳频道（news.qq.com/d/mianyang），自动提取关联集团、潜在商机线索与运营商 DICT 业务切入推荐
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PluginQuickActionsBar
            mountTarget="signals"
            onSuccess={(s) => {
              setMsg(s);
              void loadNews();
            }}
            onError={(e) => setErr(e)}
          />
          <Button size="sm" variant="outline" onClick={() => void loadNews()}>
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

      {/* 顶部汇总 KPI 卡片 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              已保存绵阳新闻
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{total} 条</div>
            <p className="mt-1 text-xs text-muted-foreground">插件 qq_mianyang_news 自动入库</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-amber-500">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              高价值商机资讯（≥65分）
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-600 dark:text-amber-400">
              {highValueCount} 条
            </div>
            <p className="mt-1 text-xs text-muted-foreground">优先按商机价值评分排序</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              提取集团/企事业单位
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {orgsTotal} 次
            </div>
            <p className="mt-1 text-xs text-muted-foreground">自动关联系统集团客户库</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-slate-900 dark:border-l-slate-200">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              覆盖行业赛道
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{industries.length} 类</div>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {industries.slice(0, 3).join(" / ") || "等待抓取"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 手动触发采集控制栏 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">采集腾讯新闻·绵阳频道</CardTitle>
          <CardDescription className="text-xs">
            支持按关键词定向抓取或全量抓取最新绵阳新闻，自动完成正文解析、集团抽取与 DICT 业务推荐
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2.5">
            <Input
              className="h-9 w-56 text-xs"
              placeholder="可选关键词（如：高速、园区、医院）"
              value={crawlKeyword}
              onChange={(e) => setCrawlKeyword(e.target.value)}
            />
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
                <SelectItem value="8">抓取 8 条</SelectItem>
                <SelectItem value="15">抓取 15 条</SelectItem>
                <SelectItem value="20">抓取 20 条</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" disabled={crawling} onClick={() => void handleCrawlNow()}>
              {crawling ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="mr-1.5 h-3.5 w-3.5" />
              )}
              {crawling ? "正在抓取并解析新闻..." : "立即抓取绵阳新闻"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 筛选栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">新闻商机与业务推荐卡片（{items.length} 条）</div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-52 text-xs"
            placeholder="搜索标题、集团、商机或推荐业务..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <Button
            size="xs"
            variant={onlyHighValue ? "default" : "outline"}
            onClick={() => setOnlyHighValue((v) => !v)}
          >
            <Sparkles className="mr-1 h-3 w-3" />
            仅看高价值
          </Button>
          {industries.slice(0, 5).map((ind) => (
            <Button
              key={ind}
              size="xs"
              variant={industryFilter === ind ? "default" : "outline"}
              onClick={() => setIndustryFilter((v) => (v === ind ? "" : ind))}
            >
              {ind}
            </Button>
          ))}
        </div>
      </div>

      {/* 新闻商机与业务推荐卡片墙 */}
      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            暂无行业新闻记录，点击上方「立即抓取绵阳新闻」即可从腾讯新闻绵阳频道拉取并分析
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => {
            const high = item.opportunity_value_score >= 65;
            return (
              <Card
                key={item.id}
                className={`border-l-4 ${
                  high ? "border-l-amber-500" : "border-l-blue-600"
                }`}
              >
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={high ? "default" : "secondary"} className="text-[11px]">
                        {item.industry}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {item.region}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={`font-mono text-[11px] ${
                          high
                            ? "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : ""
                        }`}
                      >
                        价值 {item.opportunity_value_score}分
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {item.published_at ? item.published_at.slice(0, 10) : "-"}
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-base leading-snug">{item.title}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-3 text-xs">
                  {/* 1. 提取的集团/单位 */}
                  <div className="space-y-1.5 rounded-lg bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1 font-semibold text-foreground">
                      <Building2 className="h-3.5 w-3.5 text-blue-600" />
                      提取的集团 / 部门单位
                    </div>
                    {item.mentioned_orgs.length === 0 ? (
                      <div className="text-muted-foreground">暂未识别到明确企事业单位</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {item.mentioned_orgs.map((org) => (
                          <Badge key={org} variant="outline" className="bg-background text-[11px]">
                            {org}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {item.matched_crm_customers.length > 0 && (
                      <div className="pt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                        已关联系统集团库：
                        {item.matched_crm_customers.map((c) => c.name).join("、")}
                      </div>
                    )}
                  </div>

                  {/* 2. 提取的商机线索 */}
                  {item.opportunity_clues.length > 0 && (
                    <div className="space-y-1 rounded-lg border border-amber-400/40 bg-amber-50/60 p-2.5 dark:bg-amber-950/20">
                      <div className="flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300">
                        <Target className="h-3.5 w-3.5" />
                        潜在商机线索
                      </div>
                      <ul className="list-disc space-y-1 pl-4 text-[11px] text-muted-foreground">
                        {item.opportunity_clues.map((c, idx) => (
                          <li key={idx}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 3. DICT 业务推荐 */}
                  {item.business_recommendations.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-blue-500/30 bg-blue-50/50 p-2.5 dark:bg-blue-950/20">
                      <div className="flex items-center gap-1 font-semibold text-blue-900 dark:text-blue-200">
                        <Lightbulb className="h-3.5 w-3.5 text-blue-600" />
                        政企 DICT 业务切入推荐
                      </div>
                      {item.business_recommendations.map((rec, idx) => (
                        <div key={idx} className="rounded-md bg-background/80 p-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">{rec.product}</span>
                            <Badge
                              variant={rec.priority === "高" ? "default" : "secondary"}
                              className="text-[10px]"
                            >
                              {rec.priority}优先
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                            {rec.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-border pt-2">
                    <span className="text-[11px] text-muted-foreground">
                      来源：{item.source_name}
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
