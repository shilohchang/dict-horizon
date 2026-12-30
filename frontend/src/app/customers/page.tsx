"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  Lock,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";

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
import { FocusStarMenu } from "@/components/common/focus-star-menu";
import { ScrollShadowBox } from "@/components/common/scroll-shadow-box";
import { VisitPolicyGuide } from "@/components/customers/visit-policy-guide";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, CustomerDetailResponse, CustomerSummaryItem } from "@/lib/api";

const OUTCOME_LABELS: Record<string, string> = {
  in_progress: "在途推进",
  won: "中标",
  lost_competitor: "丢标（他网）",
  ignored: "忽略",
};

const TIER_STYLE: Record<string, { badge: string; border: string; label: string }> = {
  "1": { badge: "bg-slate-900 text-white", border: "border-l-slate-900", label: "1 号决策人" },
  "3": { badge: "bg-blue-600 text-white", border: "border-l-blue-600", label: "3 号核心分管" },
  N: { badge: "bg-slate-200 text-slate-800", border: "border-l-slate-300", label: "N 号业务经办" },
};

/** 集团级别红绿灯标签映射：A级红灯重点、B级黄灯关注、C级绿灯常规、其他灰灯 */
function getGradeTrafficLight(grade: string) {
  const g = (grade || "").toUpperCase();
  if (g.startsWith("A")) {
    return {
      dot: "bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.85)]",
      pill: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
      label: g,
    };
  }
  if (g.startsWith("B")) {
    return {
      dot: "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]",
      pill: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
      label: g,
    };
  }
  if (g.startsWith("C")) {
    return {
      dot: "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)]",
      pill: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      label: g,
    };
  }
  return {
    dot: "bg-slate-400",
    pill: "border-slate-400/30 bg-slate-500/10 text-slate-600 dark:text-slate-400",
    label: g || "常规",
  };
}

export default function CustomersPage() {
  const { user, loading } = useAuth();
  const [customers, setCustomers] = useState<CustomerSummaryItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [onlyWithProjects, setOnlyWithProjects] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<CustomerDetailResponse | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [tier, setTier] = useState("3");
  const [cName, setCName] = useState("");
  const [cTitle, setCTitle] = useState("");
  const [cDept, setCDept] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cRole, setCRole] = useState("核心分管");

  const [fuContact, setFuContact] = useState("");
  const [fuContent, setFuContent] = useState("");
  const [fuNext, setFuNext] = useState("");

  const PAGE_SIZE = 48;

  const loadList = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.customers({
        q: searchQ.trim() || undefined,
        grade: gradeFilter || undefined,
        has_projects: onlyWithProjects || undefined,
        page: 1,
        page_size: PAGE_SIZE,
      });
      setCustomers(res.data.items);
      setTotalCount(res.data.total);
      setPage(1);
      if (res.data.items.length > 0) {
        setSelectedId((prev) =>
          prev && res.data.items.some((i) => i.id === prev)
            ? prev
            : res.data.items[0].id
        );
      } else {
        setSelectedId(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载客户列表失败");
    }
  }, [user, searchQ, gradeFilter, onlyWithProjects]);

  const loadMore = useCallback(async () => {
    if (!user || loadingMore || customers.length >= totalCount) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await api.customers({
        q: searchQ.trim() || undefined,
        grade: gradeFilter || undefined,
        has_projects: onlyWithProjects || undefined,
        page: nextPage,
        page_size: PAGE_SIZE,
      });
      setCustomers((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        const merged = [...prev];
        for (const item of res.data.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setTotalCount(res.data.total);
      setPage(nextPage);
    } catch {
      // ignore transient load-more error
    } finally {
      setLoadingMore(false);
    }
  }, [
    user,
    loadingMore,
    customers.length,
    totalCount,
    page,
    searchQ,
    gradeFilter,
    onlyWithProjects,
  ]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const res = await api.customerDetail(id);
      setDetail(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载客户详情失败");
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId !== null) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  async function handleAddContact() {
    if (!selectedId || !cName.trim()) return;
    setError("");
    setMessage("");
    try {
      await api.addCustomerContact(selectedId, {
        tier_13n: tier,
        name: cName.trim(),
        title: cTitle.trim(),
        department: cDept.trim(),
        phone: cPhone.trim(),
        role_in_decision: cRole.trim(),
        relationship_level: "medium",
      });
      setCName("");
      setCTitle("");
      setCDept("");
      setCPhone("");
      setMessage("已新增 13N 关键联系人");
      void loadDetail(selectedId);
      void loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "新增联系人失败");
    }
  }

  async function handleAddFollowup() {
    if (!selectedId || !fuContent.trim()) return;
    setError("");
    setMessage("");
    try {
      await api.addCustomerFollowup(selectedId, {
        contact_name: fuContact.trim(),
        followup_type: "visit",
        content: fuContent.trim(),
        next_plan: fuNext.trim(),
      });
      setFuContact("");
      setFuContent("");
      setFuNext("");
      setMessage("已记录客户跟进动态");
      void loadDetail(selectedId);
      void loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "新增跟进失败");
    }
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以查看客户管理（13N 体系）
          </CardTitle>
          <CardDescription>
            客户经理仅可见本人负责集团单位；三/四级经理与系统管理员可统筹查看。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  const totalWon = customers.reduce((acc, c) => acc + c.won_amount_wan, 0);
  const totalPipeline = customers.reduce((acc, c) => acc + c.pipeline_amount_wan, 0);
  const totalContacts = customers.reduce((acc, c) => acc + c.contact_total, 0);

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      {/* 左侧独立集团单位列表栏（按示意图：名称 + 红绿灯级别标签 + 在途商机高亮） */}
      <aside className="flex w-full shrink-0 flex-col rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80 lg:sticky lg:top-0 lg:h-[calc(100vh-7rem)] lg:w-80">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            集团单位列表
          </div>
          <span className="font-mono text-xs text-slate-500">
            {customers.length}/{totalCount.toLocaleString()}
          </span>
        </div>

        <div className="mb-2.5 space-y-2">
          <Input
            className="h-8 text-xs"
            placeholder="搜索集团名称或编码..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <div className="flex flex-wrap gap-1">
            {[
              ["", "全部"],
              ["A", "A级"],
              ["B", "B级"],
              ["C", "C级"],
              ["D", "D级"],
            ].map(([val, label]) => (
              <Button
                key={val}
                type="button"
                size="xs"
                variant={gradeFilter === val ? "default" : "outline"}
                onClick={() => setGradeFilter(val)}
                className="h-6 px-2 text-[11px]"
              >
                {label}
              </Button>
            ))}
            <Button
              type="button"
              size="xs"
              variant={onlyWithProjects ? "default" : "outline"}
              onClick={() => setOnlyWithProjects((v) => !v)}
              className={`h-6 px-2 text-[11px] ${
                onlyWithProjects ? "bg-amber-500 text-white hover:bg-amber-600" : ""
              }`}
            >
              在途商机
            </Button>
          </div>
        </div>

        <ScrollShadowBox
          className="min-h-0 flex-1"
          hasMore={customers.length < totalCount}
          onReachBottom={() => void loadMore()}
          contentClassName="h-[360px] lg:h-full space-y-2 py-1"
        >
          {customers.map((c) => {
            const selected = selectedId === c.id;
            const light = getGradeTrafficLight(c.grade);
            const hasOpp = c.has_active_opportunity || c.pipeline_amount_wan > 0;

            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedId(c.id);
                  }
                }}
                className={`w-full cursor-pointer rounded-lg border p-2.5 text-left transition-all duration-200 ${
                  selected
                    ? "border-blue-500 bg-blue-600/15 ring-1 ring-blue-500/60 dark:border-blue-400 dark:bg-blue-500/20"
                    : c.is_focused
                      ? "border-amber-400 bg-amber-50/80 ring-1 ring-amber-400/50 dark:border-amber-400/70 dark:bg-amber-500/15"
                      : hasOpp
                        ? "border-amber-400/70 bg-amber-50/70 hover:border-amber-500 dark:border-amber-400/45 dark:bg-amber-500/10 dark:hover:border-amber-400"
                        : "border-slate-200 bg-white hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-600"
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {c.name}
                    </span>
                    <FocusStarMenu
                      entityType="customer"
                      entityId={c.id}
                      isFocused={c.is_focused}
                      focusRemainingDays={c.focus_remaining_days}
                      maxFocusDays={c.max_focus_days}
                      onUpdated={() => void loadList()}
                    />
                  </div>
                  <span
                    title={`综合评分 ${c.priority_score} 分（级别 ${c.score_breakdown?.grade_score ?? 0} + 项目 ${c.score_breakdown?.project_score ?? 0} + 金额 ${c.score_breakdown?.amount_score ?? 0} + 未打卡催办 ${c.score_breakdown?.followup_score ?? 0}）`}
                    className="shrink-0 rounded bg-slate-900/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-white/10 dark:text-slate-100"
                  >
                    {c.priority_score}分
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                  {/* 红绿灯级别标签 */}
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${light.pill}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${light.dot}`} />
                    {light.label}
                  </span>

                  <div className="flex items-center gap-1">
                    {c.followup_alert && (
                      <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-300">
                        {c.followup_alert}
                      </span>
                    )}
                    {/* 是否有在途商机（有则高亮显示） */}
                    {hasOpp ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-white shadow-[0_0_10px_rgba(245,158,11,0.5)]">
                        <Sparkles className="h-3 w-3" />
                        在途商机
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">无在途</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {loadingMore && (
            <div className="py-2 text-center text-xs text-slate-400">
              正在加载更多...
            </div>
          )}
        </ScrollShadowBox>
      </aside>

      {/* 右侧主内容区：汇总 KPI + 选中集团详情 */}
      <div className="min-w-0 flex-1 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              客户管理（集团单位与 13N 联系人）
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              集团单位档案、1+3+N 关键联系人、项目开展与跟进记录
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新
          </Button>
        </div>

        {/* 顶部核心汇总指标卡 */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="border-l-4 border-l-slate-900">
            <CardHeader className="pb-1">
              <CardTitle className="text-xs text-slate-500">管辖集团单位总数</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">{totalCount.toLocaleString()} 家</div>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-emerald-600">
            <CardHeader className="pb-1">
              <CardTitle className="text-xs text-slate-500">累计中标金额</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-emerald-700">
                {totalWon.toFixed(0)} <span className="text-sm font-normal">万</span>
              </div>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-blue-600">
            <CardHeader className="pb-1">
              <CardTitle className="text-xs text-slate-500">在途商机储备</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-blue-700">
                {totalPipeline.toFixed(0)} <span className="text-sm font-normal">万</span>
              </div>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-amber-500">
            <CardHeader className="pb-1">
              <CardTitle className="text-xs text-slate-500">已建档 13N 联系人</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold text-amber-700">{totalContacts} 位</div>
            </CardContent>
          </Card>
        </div>

        {/* 公司 DICT 项目管理规范（3.0）客户拜访与服务日志要求 */}
        <VisitPolicyGuide />

        {message && (
          <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* 选中客户详情卡片区 */}
        {detail ? (
          <div className="ui-fade-in space-y-4" key={detail.customer.id}>
            <Card className="bg-white">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">{detail.customer.name}</CardTitle>
                    <CardDescription>
                      编码：{detail.customer.group_code} · 区域：{detail.customer.region} · 行业：
                      {detail.customer.industry} · 责任客户经理：
                      {detail.customer.account_manager_name}
                    </CardDescription>
                  </div>
                  <Badge variant="secondary">{detail.customer.org_name}</Badge>
                </div>
              </CardHeader>
            </Card>

            <Tabs defaultValue="contacts" className="space-y-4">
              <TabsList>
                <TabsTrigger value="contacts">
                  13N 关键联系人（{detail.contacts_13n.length}）
                </TabsTrigger>
                <TabsTrigger value="projects">
                  项目开展情况（{detail.projects.length}）
                </TabsTrigger>
                <TabsTrigger value="followups">
                  客户跟进记录（{detail.followups.length}）
                </TabsTrigger>
              </TabsList>

              <TabsContent value="contacts" className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {detail.contacts_13n.map((ct) => {
                    const st = TIER_STYLE[ct.tier_13n] || TIER_STYLE.N;
                    return (
                      <Card key={ct.id} className={`border-l-4 ${st.border}`}>
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between gap-2">
                            <Badge className={st.badge}>{st.label}</Badge>
                            <Badge variant="outline" className="text-[11px]">
                              关系：{ct.relationship_level}
                            </Badge>
                          </div>
                          <CardTitle className="pt-1 text-base">
                            {ct.name}{" "}
                            <span className="text-xs font-normal text-slate-500">{ct.title}</span>
                          </CardTitle>
                          <CardDescription className="text-xs">
                            {ct.department} · {ct.role_in_decision}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-1.5 text-xs">
                          <div className="flex items-center gap-1.5 font-mono text-slate-700">
                            <Phone className="h-3.5 w-3.5 text-slate-400" />
                            {ct.phone || "未录入"}
                          </div>
                          {ct.notes && <p className="text-slate-500">{ct.notes}</p>}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                <Card className="bg-slate-50/70">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-1.5 text-sm">
                      <UserPlus className="h-4 w-4" />
                      补充 13N 关键联系人
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Select
                        value={tier}
                        onValueChange={(v) => {
                          if (v) setTier(v);
                        }}
                      >
                        <SelectTrigger className="w-full bg-background">
                          <SelectValue placeholder="选择 13N 层级" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">1 号位（主要决策人）</SelectItem>
                          <SelectItem value="3">3 号位（核心分管/处室）</SelectItem>
                          <SelectItem value="N">N 号位（经办/技术对接）</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        className="bg-white"
                        placeholder="姓名"
                        value={cName}
                        onChange={(e) => setCName(e.target.value)}
                      />
                      <Input
                        className="bg-white"
                        placeholder="职务"
                        value={cTitle}
                        onChange={(e) => setCTitle(e.target.value)}
                      />
                      <Input
                        className="bg-white"
                        placeholder="部门/处室"
                        value={cDept}
                        onChange={(e) => setCDept(e.target.value)}
                      />
                      <Input
                        className="bg-white"
                        placeholder="联系电话"
                        value={cPhone}
                        onChange={(e) => setCPhone(e.target.value)}
                      />
                      <Input
                        className="bg-white"
                        placeholder="决策角色"
                        value={cRole}
                        onChange={(e) => setCRole(e.target.value)}
                      />
                    </div>
                    <Button size="sm" onClick={() => void handleAddContact()}>
                      <Users className="mr-1.5 h-3.5 w-3.5" />
                      添加联系人
                    </Button>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="projects">
                <div className="grid gap-4 md:grid-cols-2">
                  {detail.projects.map((p) => (
                    <Card key={p.id}>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={
                              p.bid_outcome === "won"
                                ? "default"
                                : p.bid_outcome === "lost_competitor"
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {OUTCOME_LABELS[p.bid_outcome] || p.bid_outcome}
                          </Badge>
                          <span className="font-mono text-xs text-slate-400">
                            {p.revenue_month}
                          </span>
                        </div>
                        <CardTitle className="pt-1 text-base">{p.name}</CardTitle>
                      </CardHeader>
                      <CardContent className="flex items-end justify-between">
                        <div>
                          <div className="text-xs text-slate-500">项目商机金额</div>
                          <div className="text-2xl font-bold text-slate-900">
                            {p.amount_wan} <span className="text-xs font-normal">万元</span>
                          </div>
                        </div>
                        <div className="text-right text-xs text-slate-500">
                          <div>阶段：{p.stage}</div>
                          <div>
                            上次跟进：{p.last_followup_at ? p.last_followup_at.slice(0, 10) : "-"}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="followups" className="space-y-4">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <MessageSquarePlus className="h-4 w-4" />
                      新增客户跟进记录
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        placeholder="对接人姓名"
                        value={fuContact}
                        onChange={(e) => setFuContact(e.target.value)}
                      />
                      <Input
                        placeholder="下一步推进计划"
                        value={fuNext}
                        onChange={(e) => setFuNext(e.target.value)}
                      />
                    </div>
                    <Textarea
                      rows={2}
                      placeholder="本次拜访/交流纪要..."
                      value={fuContent}
                      onChange={(e) => setFuContent(e.target.value)}
                    />
                    <Button size="sm" onClick={() => void handleAddFollowup()}>
                      提交跟进记录
                    </Button>
                  </CardContent>
                </Card>

                <div className="grid gap-3 md:grid-cols-2">
                  {detail.followups.map((f) => (
                    <Card key={f.id}>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-medium text-slate-800">{f.author_name}</span>
                          <span>
                            {f.followed_at ? f.followed_at.slice(0, 16).replace("T", " ") : ""}
                          </span>
                        </div>
                        <CardDescription className="text-xs">
                          对接人：{f.contact_name || "-"}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-1.5 text-sm">
                        <p className="text-slate-800">{f.content}</p>
                        {f.next_plan && (
                          <p className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-800">
                            下一步：{f.next_plan}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        ) : (
          <Card>
            <CardContent className="p-8 text-center text-sm text-slate-500">
              请在左侧选择集团单位查看详情
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
