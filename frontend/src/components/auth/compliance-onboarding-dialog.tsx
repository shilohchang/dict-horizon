"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ACK_KEY_PREFIX = "dict_horizon_compliance_ack_v1_";

interface ComplianceOnboardingDialogProps {
  username: string;
}

const COMPLIANCE_CLAUSES = [
  {
    title: "一、严禁泄露商机与客户敏感信息",
    body: "本系统内沉淀的政企集团单位档案、1+3+N 关键联系人信息、在途商机、项目进度、报价线索及经营分析报表均属于企业内部业务资料。严禁以截屏、拍照、批量导出、外发邮件或即时通讯转发等方式向无关人员或外部机构泄露。",
  },
  {
    title: "二、严禁使用自动化脚本或 AI 工具爬取、接管操作",
    body: "严禁使用任何网络爬虫、自动化浏览器（如 Selenium / Playwright / Puppeteer）、鼠标连点器、脚本插件或第三方 AI Agent 工具对本平台页面及接口进行批量抓取、自动化点击或代操作。",
  },
  {
    title: "三、严禁共享账号与违规环境接入",
    body: "系统账号实行实名责任制，仅限本人使用，严禁将账号密码、短信验证码、Passkey 通行密钥或一次性激活码出借、共享给他人；请勿在不可信公网设备或境外代理网络环境中登录使用。",
  },
  {
    title: "四、AI 辅助生成内容须经人工严格复核",
    body: "系统内生成的商机研判结论、项目方案草稿与报批材料草稿均属于“AI 辅助生成草稿”，正式使用前必须由责任人进行业务与合规复核，严禁在草稿中编造正式公文编号或作出承诺性报价。",
  },
  {
    title: "五、全链路审计留痕与违规处置",
    body: "系统对所有登录认证、数据查询、导出及交互行为实施后台全链路审计留痕。一旦监测到违反上述规范的异常或违规操作，系统将自动终止会话并限制账号登录，情节严重者将按公司安全合规制度追责。",
  },
];

export function ComplianceOnboardingDialog({
  username,
}: ComplianceOnboardingDialogProps) {
  const [open, setOpen] = useState(false);
  const [scrolledToBottom, setScrolledToBottom] = useState(false);
  const [checked, setChecked] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!username || typeof window === "undefined") return;
    const acked = window.localStorage.getItem(`${ACK_KEY_PREFIX}${username}`);
    if (!acked) {
      setOpen(true);
      setScrolledToBottom(false);
      setChecked(false);
    }
  }, [username]);

  // 如果大屏下内容无需滚动即已完整展示，直接视为已滚动到底部
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const el = scrollRef.current;
      if (el && el.scrollHeight <= el.clientHeight + 8) {
        setScrolledToBottom(true);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 12) {
      setScrolledToBottom(true);
    }
  }

  function handleAccept() {
    if (!scrolledToBottom || !checked) return;
    if (typeof window !== "undefined" && username) {
      window.localStorage.setItem(`${ACK_KEY_PREFIX}${username}`, new Date().toISOString());
    }
    setOpen(false);
  }

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={() => {}} disablePointerDismissal>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-5 w-5 text-amber-500" />
            安全与合规使用须知
          </DialogTitle>
          <DialogDescription className="text-xs">
            首次登录请完整阅读以下条款并滑动至底部，确认后方可进入系统使用。
          </DialogDescription>
        </DialogHeader>

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="app-scroll max-h-[46vh] space-y-3 overflow-y-auto rounded-lg border border-border bg-muted/30 p-4 text-xs leading-relaxed"
        >
          {COMPLIANCE_CLAUSES.map((clause) => (
            <div key={clause.title} className="space-y-1">
              <div className="font-semibold text-foreground">{clause.title}</div>
              <p className="text-muted-foreground">{clause.body}</p>
            </div>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs select-none">
          <Checkbox
            checked={checked}
            disabled={!scrolledToBottom}
            onCheckedChange={(v) => setChecked(Boolean(v))}
          />
          <span className={scrolledToBottom ? "text-foreground" : "text-muted-foreground"}>
            {scrolledToBottom
              ? "我已完整阅读并承诺严格遵守上述安全与合规使用须知"
              : "请先向下滑动阅读完所有条款"}
          </span>
        </label>

        <DialogFooter>
          <Button
            className="w-full sm:w-auto"
            disabled={!scrolledToBottom || !checked}
            onClick={handleAccept}
          >
            同意并进入系统
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
