"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BellRing,
  BookOpen,
  Briefcase,
  Building2,
  Database,
  FileCheck2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogIn,
  LogOut,
  Moon,
  PlugZap,
  Radar,
  Scale,
  ShieldCheck,
  Sun,
  UserCircle2,
  Users,
} from "lucide-react";

import { AccountBindingDialog } from "@/components/auth/account-binding-dialog";
import { useAuth } from "@/components/auth/auth-context";
import { ComplianceOnboardingDialog } from "@/components/auth/compliance-onboarding-dialog";
import { ImportDataButton } from "@/components/sync/import-data-button";
import { useTheme } from "@/components/theme/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BRAND, NAV_GROUPS, NAV_ITEMS, TOP_NAV_ITEMS } from "@/config/navigation";
import { api } from "@/lib/api";
import { getDeviceFingerprint, startAutoClickerMonitor } from "@/lib/risk-sensor";
import { cn } from "@/lib/utils";

const APP_VERSION = process.env.NEXT_PUBLIC_GIT_COMMIT || "dev";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  BarChart3,
  Building2,
  FolderKanban,
  PlugZap,
  Radar,
  BellRing,
  Briefcase,
  Scale,
  FileText,
  FileCheck2,
  BookOpen,
  Database,
  ShieldCheck,
  Users,
};

const DATA_SCOPE_LABEL: Record<string, string> = {
  all: "全量统筹",
  org_tree: "本级及下辖",
  own_group: "本人集团单位",
  system: "系统自动任务",
  self: "个人范围",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { theme, source, toggleTheme } = useTheme();

  // 未登录时直接跳转登录页，不渲染任何受保护界面
  useEffect(() => {
    if (pathname !== "/login" && !loading && !user) {
      router.replace("/login");
    }
  }, [pathname, loading, user, router]);

  // 登录后开启鼠标点击器异常行为实时探针
  useEffect(() => {
    if (!user) return;
    return startAutoClickerMonitor((detail) => {
      void api
        .reportBehaviorAnomaly({
          rule_code: "auto_clicker",
          device_fp: getDeviceFingerprint(),
          detail,
        })
        .then((res) => {
          if (res.data.banned) {
            logout();
            router.replace("/login");
          }
        })
        .catch(() => {
          // ignore transient telemetry error
        });
    });
  }, [user, logout, router]);

  const themeTooltip =
    theme === "dark"
      ? `当前夜间模式（${source === "system" ? "跟随系统" : source === "time" ? "按时间自动" : "手动"}），点击切换白天模式`
      : `当前白天模式（${source === "system" ? "跟随系统" : source === "time" ? "按时间自动" : "手动"}），点击切换夜间模式`;

  if (pathname === "/login") {
    return (
      <div className="app-scroll relative h-screen overflow-y-auto">
        <div className="fixed right-5 top-4 z-30">
          <Button
            size="icon"
            variant="outline"
            className="bg-white/80 backdrop-blur-md dark:bg-slate-900/80"
            onClick={toggleTheme}
            title={themeTooltip}
            aria-label={themeTooltip}
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-slate-700" />
            )}
          </Button>
        </div>
        {children}
      </div>
    );
  }

  // 未登录或鉴权校验中：什么都不返回，等待直接跳转至登录界面
  if (loading || !user) {
    return null;
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* 左侧导航栏（固定高度，不随主内容滚动） */}
      <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            DH
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight">
              {BRAND.displayNameZh}
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {BRAND.displayNameEn}
            </div>
          </div>
        </div>
        <Separator />

        <nav className="app-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {/* 顶部置顶入口（不分类）：工作台 & 数据分析 */}
          <div className="space-y-0.5">
            {TOP_NAV_ITEMS.map((item) => {
              const Icon = ICON_MAP[item.icon] ?? LayoutDashboard;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center justify-between rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.title}</span>
                  </span>
                </Link>
              );
            })}
          </div>

          <Separator />

          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group}>
                <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground/70">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = ICON_MAP[item.icon] ?? LayoutDashboard;
                    const active =
                      item.href === "/"
                        ? pathname === "/"
                        : pathname.startsWith(item.href);

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cn(
                          "flex items-center justify-between rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.title}</span>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <Separator />
        <div className="p-4 text-xs text-muted-foreground">
          <div className="truncate">{BRAND.sloganZh}</div>
        </div>
      </aside>

      {/* 主内容区（顶栏固定，滚动条仅嵌入 main 内部） */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-10 flex h-16 shrink-0 items-center justify-between border-b border-border bg-card/95 px-6 backdrop-blur">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold text-foreground">
                {BRAND.fullName}
              </h1>
              <Badge
                variant="outline"
                title={`Git Commit: ${APP_VERSION}`}
                className="h-4 shrink-0 border-border/60 px-1.5 font-mono text-[10px] font-normal text-muted-foreground/65"
              >
                {APP_VERSION}
              </Badge>
            </div>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              {BRAND.sloganEn}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {/* 白天/夜间切换按钮：位于顶栏右边组最左侧，使用官方 Tooltip */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="outline"
                    onClick={toggleTheme}
                    aria-label={themeTooltip}
                  />
                }
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4 text-foreground" />
                )}
              </TooltipTrigger>
              <TooltipContent>{themeTooltip}</TooltipContent>
            </Tooltip>

            {/* 顶栏导入数据按钮（自动检测插件 + 上次导入时间 + 未装飘红 + 官方 Dialog 指引） */}
            <ImportDataButton />

            {user ? (
              <div className="flex items-center gap-2">
                <div className="hidden items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs sm:flex">
                  <UserCircle2 className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium text-foreground">
                    {user.display_name}
                  </span>
                  <Badge variant="outline" className="text-[11px]">
                    {user.role_names.join(" / ")}
                  </Badge>
                  <Badge variant="secondary" className="text-[11px]">
                    {DATA_SCOPE_LABEL[user.data_scope] || user.data_scope}
                  </Badge>
                </div>
                <AccountBindingDialog />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    router.push("/login");
                  }}
                >
                  切换角色
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    logout();
                    router.push("/login");
                  }}
                >
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <Button size="sm" render={<Link href="/login" />}>
                <LogIn className="mr-1.5 h-4 w-4" />
                登录 / 切换角色
              </Button>
            )}
          </div>
        </header>

        <main className="app-scroll flex-1 overflow-y-auto p-6">
          <div key={pathname} className="ui-fade-in">
            {children}
          </div>
        </main>
      </div>
      <ComplianceOnboardingDialog username={user.username} />
    </div>
  );
}
