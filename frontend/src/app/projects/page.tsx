"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Award,
  CalendarClock,
  ExternalLink,
  Eye,
  FileJson,
  FileText,
  Gavel,
  Lock,
  Newspaper,
  PlusCircle,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  ProjectFullDetailResponse,
  ProjectItem,
  ShareSummary,
} from "@/lib/api";

const STAGE_LABEL: Record<string, string> = {
  lead: "线索发现",
  clarify: "需求澄清",
  proposal: "方案编制",
  approval: "报批立项",
  bidding: "招投标",
  delivery: "交付实施",
  closed: "已结案",
};

const OUTCOME_LABEL: Record<string, string> = {
  in_progress: "在途推进",
  won: "中标",
  lost_competitor: "丢标（他网）",
  ignored: "忽略",
};

const HEALTH_STYLE: Record<string, { label: string; dot: string; badge: string }> = {
  green: { label: "健康", dot: "bg-emerald-500", badge: "bg-emerald-600 text-white" },
  yellow: { label: "预警", dot: "bg-amber-400", badge: "bg-amber-500 text-white" },
  red: { label: "风险", dot: "bg-rose-500", badge: "bg-rose-600 text-white" },
};

const LOG_TYPE_BADGE: Record<string, string> = {
  weekly_update: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  audit_log: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  opportunity_followup: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  customer_followup: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};

export default function ProjectsPage() {
  const { user, loading } = useAuth();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [share, setShare] = useState<ShareSummary | null>(null);
  const [selectedProj, setSelectedProj] = useState<ProjectItem | null>(null);
  const [outcomeFilter, setOutcomeFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [weekLabel, setWeekLabel] = useState("2026-W53");
  const [progress, setProgress] = useState("");
  const [nextPlan, setNextPlan] = useState("");
  const [blockers, setBlockers] = useState("");
  const [healthSnap, setHealthSnap] = useState("green");

  const [cw, setCw] = useState("0.40");
  const [aw, setAw] = useState("0.60");
  const [tc, setTc] = useState("0.50");
  const [ta, setTa] = useState("0.55");
  const [excludeIgnored, setExcludeIgnored] = useState(true);

  // 项目综合详情弹窗（日志 + 行业动态 + 类似项目招标动态 + DICT4.0）
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<ProjectFullDetailResponse | null>(null);

  async function openProjectDetail(projId: number) {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await api.projectDetail(projId);
      setDetailData(res.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载项目详情失败");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  const loadProjects = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.projects(
        outcomeFilter ? { bid_outcome: outcomeFilter } : undefined
      );
      setProjects(res.data.items);
      setShare(res.data.share_summary);
      const cs = res.data.share_summary.city_scoring;
      setCw(String(cs.count_share_weight));
      setAw(String(cs.amount_share_weight));
      setTc(String(cs.target_count_share_pct / 100));
      setTa(String(cs.target_amount_share_pct / 100));
      setExcludeIgnored(cs.exclude_ignored);

      if (res.data.items.length > 0) {
        setSelectedProj((prev) => {
          if (!prev) return res.data.items[0];
          return res.data.items.find((i) => i.id === prev.id) || res.data.items[0];
        });
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载项目失败");
    }
  }, [user, outcomeFilter]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  async function handleOutcomeChange(projId: number, outcome: string) {
    setErr("");
    setMsg("");
    try {
      const competitor =
        outcome === "lost_competitor"
          ? "其他运营商"
          : outcome === "ignored"
            ? "非运营商中标"
            : "";
      await api.updateProjectOutcome(projId, {
        bid_outcome: outcome,
        competitor_name: competitor,
      });
      setMsg("项目定标结果已更新，数量份额、金额份额与市公司评分已重算");
      void loadProjects();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "更新失败");
    }
  }

  async function handleAddWeekly() {
    if (!selectedProj || !progress.trim()) return;
    setErr("");
    setMsg("");
    try {
      await api.addProjectWeeklyUpdate(selectedProj.id, {
        week_label: weekLabel.trim() || "2026-W53",
        progress_summary: progress.trim(),
        next_week_plan: nextPlan.trim(),
        risks_or_blockers: blockers.trim(),
        health_snapshot: healthSnap,
      });
      setProgress("");
      setNextPlan("");
      setBlockers("");
      setMsg("每周进展动态已提交并刷新项目健康度与跟进时间");
      void loadProjects();
      if (detailOpen && detailData?.project.id === selectedProj.id) {
        void openProjectDetail(selectedProj.id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "提交周报失败");
    }
  }

  async function handleSavePolicy() {
    setErr("");
    setMsg("");
    try {
      await api.updateCityScoringPolicy({
        count_share_weight: Number(cw),
        amount_share_weight: Number(aw),
        target_count_share: Number(tc),
        target_amount_share: Number(ta),
        exclude_ignored: excludeIgnored,
        base_score: 100,
        bonus_cap: 120,
      });
      setMsg("市公司下发份额评分口径已保存并重新计分");
      void loadProjects();
    } catch (e) {
      setErr(
        e instanceof Error ? e.message : "更新口径失败（需三/四级经理或系统管理员权限）"
      );
    }
  }

  if (loading) return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问项目管理与份额评分
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  const keyword = searchQ.trim().toLowerCase();
  const visibleProjects = keyword
    ? projects.filter(
        (p) =>
          (p.opportunity_code || p.project_code).toLowerCase().includes(keyword) ||
          p.name.toLowerCase().includes(keyword) ||
          p.customer_name.toLowerCase().includes(keyword)
      )
    : projects;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            项目管理与份额考核
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            项目列表追踪、进展日志、行业动态与类似项目招标动态
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void loadProjects()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          刷新
        </Button>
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

      {/* 份额与市公司口径核心 KPI 卡片 */}
      {share && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-l-4 border-l-slate-900 dark:border-l-slate-200">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  数量份额（基准 {share.city_scoring.target_count_share_pct}%）
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">
                  {share.shares.count_share_pct}%
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  中标 {share.counts.won} · 丢标 {share.counts.lost_competitor} · 忽略{" "}
                  {share.counts.ignored}
                </p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-emerald-600">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  金额份额（基准 {share.city_scoring.target_amount_share_pct}%）
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                  {share.shares.amount_share_pct}%
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  中标 {share.amounts_wan.won} 万 / 丢标 {share.amounts_wan.lost_competitor} 万
                </p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-blue-600 bg-blue-50/40 dark:bg-blue-950/25">
              <CardHeader className="flex flex-row items-center justify-between pb-1">
                <CardTitle className="text-xs font-medium text-blue-900 dark:text-blue-200">
                  市公司口径考核得分
                </CardTitle>
                <Award className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-blue-950 dark:text-blue-100">
                  {share.city_scoring.computed_score}{" "}
                  <span className="text-sm font-normal">分</span>
                </div>
                <p className="mt-1 text-xs text-blue-800 dark:text-blue-300">
                  满分 {share.city_scoring.base_score} · 封顶 {share.city_scoring.bonus_cap}
                </p>
              </CardContent>
            </Card>

            <Card className="border-l-4 border-l-amber-500">
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  在途商机储备
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-amber-600 dark:text-amber-400">
                  {share.amounts_wan.in_progress}{" "}
                  <span className="text-sm font-normal">万</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  在途 {share.counts.in_progress} 个 · 忽略 {share.amounts_wan.ignored} 万
                </p>
              </CardContent>
            </Card>
          </div>

          <Alert>
            <Activity className="h-4 w-4" />
            <AlertTitle>{share.city_scoring.policy_name}</AlertTitle>
            <AlertDescription className="text-xs">
              {share.city_scoring.formula_note} · 当前
              {share.city_scoring.exclude_ignored ? "已剔除“忽略”项目" : "包含“忽略”项目"}。
            </AlertDescription>
          </Alert>
        </>
      )}

      {/* 项目列表（shadcn Table）：商机编码、项目名称、客户名称、项目进度、操作 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                项目列表（{visibleProjects.length}）
              </CardTitle>
              <CardDescription className="text-xs">
                点击行可选中填报周进展；点击「详情」查看日志、关联行业动态与类似项目招标动态
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-8 w-52 text-xs"
                placeholder="检索商机编码、项目或客户..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {[
                  ["", "全部"],
                  ["in_progress", "在途"],
                  ["won", "中标"],
                  ["lost_competitor", "丢标"],
                  ["ignored", "忽略"],
                ].map(([val, label]) => (
                  <Button
                    key={val}
                    size="xs"
                    variant={outcomeFilter === val ? "default" : "outline"}
                    onClick={() => setOutcomeFilter(val)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="w-[155px]">商机编码</TableHead>
                  <TableHead>项目名称</TableHead>
                  <TableHead className="w-[210px]">客户名称</TableHead>
                  <TableHead className="w-[230px]">项目进度</TableHead>
                  <TableHead className="w-[180px] text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleProjects.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      暂无符合条件的项目记录
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleProjects.map((p) => {
                    const hs = HEALTH_STYLE[p.health_status] || HEALTH_STYLE.green;
                    const active = selectedProj?.id === p.id;
                    const pct = p.progress_pct ?? 25;
                    const stageText =
                      p.current_node_name || STAGE_LABEL[p.stage] || p.stage;

                    return (
                      <TableRow
                        key={p.id}
                        onClick={() => setSelectedProj(p)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? "bg-blue-500/10 hover:bg-blue-500/15"
                            : p.is_focused
                              ? "bg-amber-500/5 hover:bg-amber-500/10"
                              : ""
                        }`}
                      >
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {p.opportunity_code || p.project_code}
                        </TableCell>

                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="max-w-[300px] truncate font-medium"
                              title={p.name}
                            >
                              {p.name}
                            </span>
                            <FocusStarMenu
                              entityType="project"
                              entityId={p.id}
                              isFocused={p.is_focused}
                              focusRemainingDays={p.focus_remaining_days}
                              maxFocusDays={p.max_focus_days}
                              onUpdated={() => void loadProjects()}
                            />
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            金额：{p.amount_wan} 万元
                            {p.last_followup_at
                              ? ` · 最近跟进 ${p.last_followup_at.slice(0, 10)}`
                              : ""}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="max-w-[200px] truncate text-sm" title={p.customer_name}>
                            {p.customer_name}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {p.region}
                            {p.industry ? ` · ${p.industry}` : ""}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                <span className={`h-2 w-2 rounded-full ${hs.dot}`} />
                                <span className="max-w-[130px] truncate" title={stageText}>
                                  {stageText}
                                </span>
                              </span>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {pct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  p.bid_outcome === "won"
                                    ? "bg-emerald-500"
                                    : p.bid_outcome === "lost_competitor"
                                      ? "bg-rose-500"
                                      : "bg-blue-600"
                                }`}
                                style={{ width: `${Math.min(100, Math.max(5, pct))}%` }}
                              />
                            </div>
                          </div>
                        </TableCell>

                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            <Select
                              value={p.bid_outcome}
                              onValueChange={(v) => {
                                if (v) void handleOutcomeChange(p.id, v);
                              }}
                            >
                              <SelectTrigger size="sm" className="h-7 w-24 text-[11px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="in_progress">{OUTCOME_LABEL.in_progress}</SelectItem>
                                <SelectItem value="won">{OUTCOME_LABEL.won}</SelectItem>
                                <SelectItem value="lost_competitor">
                                  {OUTCOME_LABEL.lost_competitor}
                                </SelectItem>
                                <SelectItem value="ignored">{OUTCOME_LABEL.ignored}</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => void openProjectDetail(p.id)}
                            >
                              <Eye className="mr-1 h-3 w-3" />
                              详情
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* 下半区：每周进展动态 + 市公司评分口径调整 */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4" />
              每周进展动态{selectedProj ? ` · ${selectedProj.name}` : ""}
            </CardTitle>
            {selectedProj && (
              <CardDescription>
                健康度说明：{selectedProj.health_reason || "正常"}
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {selectedProj && (
              <>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {selectedProj.weekly_updates.map((u) => (
                    <div
                      key={u.id}
                      className="rounded-lg border border-border bg-card p-3 text-sm"
                    >
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <Badge variant="outline" className="font-mono">
                          {u.week_label}
                        </Badge>
                        <span>{u.author_name}</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed">
                        {u.progress_summary}
                      </p>
                      {u.next_week_plan && (
                        <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                          下周：{u.next_week_plan}
                        </p>
                      )}
                      {u.risks_or_blockers && (
                        <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400">
                          卡点：{u.risks_or_blockers}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <PlusCircle className="h-3.5 w-3.5" />
                    填报本周进展动态
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      placeholder="周次（如 2026-W53）"
                      value={weekLabel}
                      onChange={(e) => setWeekLabel(e.target.value)}
                    />
                    <Select
                      value={healthSnap}
                      onValueChange={(v) => {
                        if (v) setHealthSnap(v);
                      }}
                    >
                      <SelectTrigger className="w-full bg-background">
                        <SelectValue placeholder="选择健康度" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="green">健康度：健康 (绿)</SelectItem>
                        <SelectItem value="yellow">健康度：预警 (黄)</SelectItem>
                        <SelectItem value="red">健康度：风险 (红)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Textarea
                    className="bg-background"
                    rows={2}
                    placeholder="本周关键进展..."
                    value={progress}
                    onChange={(e) => setProgress(e.target.value)}
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      className="bg-background"
                      placeholder="下周计划"
                      value={nextPlan}
                      onChange={(e) => setNextPlan(e.target.value)}
                    />
                    <Input
                      className="bg-background"
                      placeholder="卡点或需协调风险"
                      value={blockers}
                      onChange={(e) => setBlockers(e.target.value)}
                    />
                  </div>
                  <Button size="sm" onClick={() => void handleAddWeekly()}>
                    提交本周动态
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <SlidersHorizontal className="h-4 w-4" />
              市公司下发评分口径配置
            </CardTitle>
            <CardDescription>
              三/四级经理或系统管理员可按市公司最新文件动态调整考核权重与达标线
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs text-muted-foreground">数量份额权重</label>
                <Input value={cw} onChange={(e) => setCw(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">金额份额权重</label>
                <Input value={aw} onChange={(e) => setAw(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">数量份额目标（0-1）</label>
                <Input value={tc} onChange={(e) => setTc(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">金额份额目标（0-1）</label>
                <Input value={ta} onChange={(e) => setTa(e.target.value)} />
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={excludeIgnored}
                onCheckedChange={(checked) => setExcludeIgnored(Boolean(checked))}
              />
              计算运营商份额时剔除“忽略”项目（未中标且未被其他运营商中标）
            </label>
            <Button size="sm" className="w-full" onClick={() => void handleSavePolicy()}>
              保存市公司评分口径并重算
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* 项目综合详情弹窗：日志情况 / 关联行业动态 / 类似项目招标动态 / DICT4.0 数据 */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-6">
              <span>{detailData?.project.name || "项目详情"}</span>
              {detailData && (
                <Badge variant="outline" className="font-mono text-xs">
                  {detailData.project.opportunity_code}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {detailData
                ? `${detailData.project.customer_name} · ${detailData.project.region} · ${detailData.project.industry || "未分类行业"} · 预算 ${detailData.project.amount_wan} 万元 · 阶段：${STAGE_LABEL[detailData.project.stage] || detailData.project.stage}`
                : "正在加载项目综合详情..."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detailData ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              正在加载日志、行业动态与类似项目招标动态...
            </div>
          ) : (
            <Tabs defaultValue="logs" className="w-full">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="logs" className="gap-1.5 text-xs">
                  <FileText className="h-3.5 w-3.5" />
                  日志情况 ({detailData.logs.length})
                </TabsTrigger>
                <TabsTrigger value="industry" className="gap-1.5 text-xs">
                  <Newspaper className="h-3.5 w-3.5" />
                  关联行业动态 ({detailData.industry_signals.length})
                </TabsTrigger>
                <TabsTrigger value="bidding" className="gap-1.5 text-xs">
                  <Gavel className="h-3.5 w-3.5" />
                  类似项目招标 ({detailData.similar_biddings.length})
                </TabsTrigger>
                <TabsTrigger value="dict4" className="gap-1.5 text-xs">
                  <FileJson className="h-3.5 w-3.5" />
                  4.0 原始详情
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: 日志情况 */}
              <TabsContent value="logs" className="mt-3">
                <div className="app-scroll max-h-[56vh] space-y-2.5 overflow-y-auto pr-1">
                  {detailData.logs.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                      暂无项目周报、跟进或操作日志记录
                    </div>
                  ) : (
                    detailData.logs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-border bg-card p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                LOG_TYPE_BADGE[log.log_type] || "bg-muted text-foreground"
                              }`}
                            >
                              {log.log_type_label}
                            </span>
                            <span className="font-semibold text-foreground">{log.title}</span>
                          </div>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {log.actor} ·{" "}
                            {log.created_at
                              ? log.created_at.slice(0, 19).replace("T", " ")
                              : "-"}
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed text-muted-foreground">
                          {log.content}
                        </p>
                        {log.extra && (
                          <p className="mt-1 text-blue-600 dark:text-blue-400">{log.extra}</p>
                        )}
                        {log.risk && (
                          <p className="mt-1 text-amber-600 dark:text-amber-400">
                            风险/卡点：{log.risk}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </TabsContent>

              {/* Tab 2: 关联行业动态 */}
              <TabsContent value="industry" className="mt-3">
                <div className="app-scroll max-h-[56vh] space-y-2.5 overflow-y-auto pr-1">
                  {detailData.industry_signals.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                      暂未匹配到相关行业政策或政务动态，可在「数据源与 MCP 扩展」中接入行业数据源
                    </div>
                  ) : (
                    detailData.industry_signals.map((sig) => (
                      <div
                        key={sig.id}
                        className="rounded-lg border border-border bg-card p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-sm text-foreground">
                            {sig.title}
                          </div>
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            {sig.signal_type}
                          </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          {sig.source_name && <span>来源：{sig.source_name}</span>}
                          {sig.department && <span>部门：{sig.department}</span>}
                          {sig.region && <span>区域：{sig.region}</span>}
                          {sig.industry && <span>行业：{sig.industry}</span>}
                          {sig.published_at && (
                            <span>发布：{sig.published_at.slice(0, 10)}</span>
                          )}
                        </div>
                        {sig.summary && (
                          <p className="mt-1.5 line-clamp-3 leading-relaxed text-muted-foreground">
                            {sig.summary}
                          </p>
                        )}
                        {sig.source_url && (
                          <a
                            href={sig.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                          >
                            查看原文
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </TabsContent>

              {/* Tab 3: 类似项目招标动态 */}
              <TabsContent value="bidding" className="mt-3">
                <div className="app-scroll max-h-[56vh] space-y-2.5 overflow-y-auto pr-1">
                  {detailData.similar_biddings.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                      暂无同类行业或关键词的类似项目招标动态
                    </div>
                  ) : (
                    detailData.similar_biddings.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-border bg-card p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary" className="text-[10px]">
                              {item.source}
                            </Badge>
                            <span className="font-semibold text-sm text-foreground">
                              {item.name}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {item.code}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>
                            {item.customer_name}
                            {item.region ? ` · ${item.region}` : ""}
                            {item.industry ? ` · ${item.industry}` : ""}
                          </span>
                          <div className="flex items-center gap-2">
                            {item.budget_clue && (
                              <span className="font-semibold text-blue-600 dark:text-blue-400">
                                {item.budget_clue}
                              </span>
                            )}
                            <Badge variant="outline" className="text-[10px]">
                              {OUTCOME_LABEL[item.status_label] || item.status_label}
                            </Badge>
                          </div>
                        </div>
                        {item.source_url && (
                          <a
                            href={item.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                          >
                            查看招标来源
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </TabsContent>

              {/* Tab 4: DICT4.0 原始详情 */}
              <TabsContent value="dict4" className="mt-3">
                <Tabs defaultValue="title" className="w-full">
                  <TabsList className="grid w-full grid-cols-4">
                    <TabsTrigger value="title">抬头详情</TabsTrigger>
                    <TabsTrigger value="process">场景流程</TabsTrigger>
                    <TabsTrigger value="nodes">场景节点</TabsTrigger>
                    <TabsTrigger value="list">列表原始字段</TabsTrigger>
                  </TabsList>
                  {(
                    [
                      ["title", detailData.dict4.title_json],
                      ["process", detailData.dict4.process_json],
                      ["nodes", detailData.dict4.nodes_json],
                      ["list", detailData.dict4.list_json],
                    ] as const
                  ).map(([key, payload]) => (
                    <TabsContent key={key} value={key} className="mt-3">
                      {payload ? (
                        <pre className="app-scroll max-h-[46vh] overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
                          {JSON.stringify(payload, null, 2)}
                        </pre>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                          暂未从 DICT4.0 同步该模块数据
                        </div>
                      )}
                    </TabsContent>
                  ))}
                </Tabs>
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
