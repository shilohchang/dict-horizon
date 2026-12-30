"use client";

import { useState } from "react";
import { BookOpenCheck, CalendarClock, Clock, Info, ShieldAlert } from "lucide-react";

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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const VISIT_TIERS = [
  {
    grade: "S 级",
    freq: "每周 1 次",
    warnDays: "15 个自然日未更新预警",
    lead: "二级经理正职",
    pill: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
  },
  {
    grade: "A 级",
    freq: "每周 1 次",
    warnDays: "30 个自然日未更新预警",
    lead: "二级经理副职及以上",
    pill: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
  },
  {
    grade: "B 级",
    freq: "每周 1 次",
    warnDays: "30 个自然日未更新预警",
    lead: "三级经理正职及以上",
    pill: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  {
    grade: "C 级",
    freq: "每双周 1 次",
    warnDays: "60 个自然日未更新预警",
    lead: "三级经理副职及以上",
    pill: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    grade: "D 级",
    freq: "每月 1 次",
    warnDays: "60 个自然日未更新预警",
    lead: "四级经理及以上",
    pill: "border-slate-400/40 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  },
];

export function VisitPolicyGuide() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Card className="border-l-4 border-l-blue-600 bg-blue-50/35 dark:bg-blue-950/20">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <CardTitle className="text-sm">
                DICT 项目管理规范（3.0）· 客户拜访与服务日志要求
              </CardTitle>
              <Badge variant="outline" className="font-mono text-[10px]">
                2.9.3.1(5)-JK
              </Badge>
            </div>
            <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
              <Info className="mr-1 h-3 w-3" />
              查看完整条款
            </Button>
          </div>
          <CardDescription className="text-xs">
            依据《政企 DICT 项目商机管理办法》分层分级走访与日志打卡要求执行
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2.5 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-background/80 p-2.5">
            <div className="flex items-center gap-1 font-semibold text-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-blue-600" />
              分层分级拜访频次
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
              <div>
                <span className="font-medium text-rose-600 dark:text-rose-400">S / A / B 级</span>：每周至少 1 次
              </div>
              <div>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">C 级</span>：每双周 1 次 ·{" "}
                <span className="font-medium">D 级</span>：每月 1 次
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background/80 p-2.5">
            <div className="flex items-center gap-1 font-semibold text-foreground">
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
              日志填报与调度时限
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
              <div>线索转派后 <strong className="text-foreground">2 个工作日内</strong> 跟进客户</div>
              <div>按天录入走访服务日志；四级经理按周、三级经理按月调度</div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background/80 p-2.5">
            <div className="flex items-center gap-1 font-semibold text-foreground">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
              未更新预警与反馈要求
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
              <div>S 级 15 天 / A·B 级 30 天 / C·D 级 60 天未更新触发预警</div>
              <div>收到预警后须在 <strong className="text-foreground">3 个工作日内</strong> 完成系统反馈</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpenCheck className="h-4 w-4 text-blue-600" />
              政企 DICT 项目商机管理办法 · 客户拜访规范
            </DialogTitle>
            <DialogDescription className="text-xs">
              摘录自线索管理、商机完善与项目拓展分层分级拜访规范
            </DialogDescription>
          </DialogHeader>

          <div className="app-scroll max-h-[68vh] space-y-4 overflow-y-auto pr-1 text-xs">
            {/* 1. 分层分级拜访与预警标准表 */}
            <div className="space-y-1.5">
              <div className="font-semibold text-foreground">一、分层分级定期拜访与预警标准（第十八、十九条）</div>
              <div className="rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead className="w-[80px]">商机等级</TableHead>
                      <TableHead className="w-[100px]">拜访频次</TableHead>
                      <TableHead>未更新预警周期</TableHead>
                      <TableHead>责任领导层级</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {VISIT_TIERS.map((t) => (
                      <TableRow key={t.grade}>
                        <TableCell>
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${t.pill}`}>
                            {t.grade}
                          </span>
                        </TableCell>
                        <TableCell className="font-semibold">{t.freq}</TableCell>
                        <TableCell className="text-muted-foreground">{t.warnDays}</TableCell>
                        <TableCell className="text-muted-foreground">{t.lead}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-[11px] text-muted-foreground">
                · <strong>拜访动作</strong>：项目干系人（1+3+N 决策链）拜访、项目启动时间与需求确认、解决方案沟通及确认。<br />
                · <strong>系统同步动作</strong>：商机信息维护、服务日志更新、项目流程推动；首代拜访须同步 DICT 全生命周期系统与指南针首代系统。<br />
                · <strong>拜访人员</strong>：项目团队成员（含首席代表、项目经理、解决方案经理、客户经理等）。
              </p>
            </div>

            {/* 2. 服务日志与层级调度 */}
            <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
              <div className="font-semibold text-foreground">二、日常走访服务日志与层级调度（第十七条）</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                <li>
                  <strong className="text-foreground">线索响应时限</strong>：商机管理员收到线索工单后 1 个工作日内转派，客户经理须在 <strong>2 个工作日内</strong> 对客户单位开展跟进。
                </li>
                <li>
                  <strong className="text-foreground">按天填报服务日志</strong>：客户经理应按天根据当日客户拜访情况填写客户走访服务日志，完整记录拜访对象、职务、拜访内容、获取线索及收集的政策性文件，并确保在项目公开招采前完成商机维护。
                </li>
                <li>
                  <strong className="text-foreground">按周 / 按月调度</strong>：四级经理按周对当周客户经理走访服务、线索及政策汇总进行沟通调度；分管三级经理按月总结汇总线索、商机、政策及重大事项，异常情况通过 DICT4.0 上报市公司集团客户部。
                </li>
              </ul>
            </div>

            {/* 3. 预警处置与押镖十步法 */}
            <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
              <div className="font-semibold text-foreground">三、预警反馈、自动挂起与“押镖十步法”（第十四、十八、十九条）</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                <li>
                  <strong className="text-foreground">预警 3 日反馈</strong>：项目经理与客户经理接收到省/市公司未更新预警后，须在 <strong>3 个工作日内</strong> 完成系统反馈；商机保持低活性超过 3 个月将自动暂停，累计暂停 6 个月自动终止。
                </li>
                <li>
                  <strong className="text-foreground">“押镖十步法”全流程画像</strong>：拜访跟进须围绕「决策链摸排、设计单位锚定、招采方式研判、代理渠道理清、生态伙伴协同、核心厂家把控、投标方案质量、项目成本管控、现场评标主导、投标策略制定」逐项落实并实时更新。
                </li>
              </ul>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
