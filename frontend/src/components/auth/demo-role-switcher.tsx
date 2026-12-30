"use client";

import { useEffect, useState } from "react";
import { ChevronRight, FlaskConical, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { api, DemoAccount } from "@/lib/api";

const DEMO_PASSWORD = "Horizon@2026";

interface DemoRoleSwitcherProps {
  onSelectLogin: (username: string, password: string) => Promise<void>;
  disabled?: boolean;
}

/**
 * 独立演示组件：6 类角色一键体验浮窗（位于页面右侧，上线前可直接删除，不影响主登录布局）
 */
export function DemoRoleSwitcher({
  onSelectLogin,
  disabled,
}: DemoRoleSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    api
      .demoAccounts()
      .then((res) => setAccounts(res.data))
      .catch(() => setAccounts([]));
  }, []);

  return (
    <div className="fixed right-5 bottom-6 z-30 flex flex-col items-end">
      <div
        className={`mb-2.5 w-80 origin-bottom-right rounded-2xl border border-white/40 bg-white/55 p-3.5 text-slate-900 backdrop-blur-[6px] backdrop-saturate-150 shadow-[0_12px_36px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.6)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-white/20 dark:bg-slate-900/60 dark:text-slate-100 ${
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "pointer-events-none translate-y-3 scale-95 opacity-0"
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <FlaskConical className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            演示功能 · 6 类角色一键切换
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-md p-1 text-slate-600 transition-colors hover:bg-white/50 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="关闭演示角色面板"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {accounts.length === 0 ? (
          <div className="rounded-lg bg-white/40 p-3 text-center text-xs text-slate-600 dark:bg-slate-950/40 dark:text-slate-400">
            未检测到后端演示账号（端口 8000）
          </div>
        ) : (
          <div className="app-scroll max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
            {accounts.map((acc) => (
              <button
                key={acc.username}
                type="button"
                disabled={disabled}
                onClick={() => void onSelectLogin(acc.username, DEMO_PASSWORD)}
                className="flex w-full items-center justify-between rounded-lg border border-white/45 bg-white/50 px-2.5 py-2 text-left transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/75 dark:border-white/15 dark:bg-slate-950/45 dark:hover:bg-slate-800/75"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">
                    {acc.display_name}
                  </div>
                  <div className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                    {acc.username} · {acc.data_scope}
                  </div>
                </div>
                <Badge variant="secondary" className="ml-2 shrink-0 text-[10px]">
                  {acc.role_names[0]}
                </Badge>
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-full border border-white/45 bg-white/40 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-[5px] shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/55 active:scale-95 dark:border-white/25 dark:bg-slate-900/55 dark:hover:bg-slate-800/70"
      >
        <FlaskConical className="h-3.5 w-3.5 text-amber-300" />
        <span>演示角色体验</span>
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform duration-300 ${open ? "rotate-90" : ""}`}
        />
      </button>
    </div>
  );
}
