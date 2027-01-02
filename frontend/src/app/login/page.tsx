"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Fingerprint,
  KeyRound,
  MessageSquareCode,
  QrCode,
  RotateCcw,
  Ticket,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { BehaviorCaptcha } from "@/components/auth/behavior-captcha";
import { CatPawShield } from "@/components/auth/catpaw-shield";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BRAND } from "@/config/navigation";
import { api, BehaviorProofPayload, getLastUsername } from "@/lib/api";

const APP_VERSION = process.env.NEXT_PUBLIC_GIT_COMMIT || "dev";

const LOGIN_BG_URL =
  "https://i0.hdslb.com/bfs/new_dyn/b42c3574a2860ba6c6cfa3c92870ef39330094126.jpg";

interface AuthMethodItem {
  code: string;
  label: string;
  hint: string;
}

const METHOD_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  sms: MessageSquareCode,
  wechat_qr: QrCode,
  passkey: Fingerprint,
  password: KeyRound,
  activation_code: Ticket,
};

export default function LoginPage() {
  const router = useRouter();
  const { loginByMethod } = useAuth();

  const [username, setUsername] = useState("");
  const [queriedUser, setQueriedUser] = useState<{
    username: string;
    methods: AuthMethodItem[];
  } | null>(null);
  const [activeMethod, setActiveMethod] = useState<string>("sms");
  const [credential, setCredential] = useState("");
  const [behaviorResetKey, setBehaviorResetKey] = useState(0);
  const [smsToken, setSmsToken] = useState("");
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [smsSending, setSmsSending] = useState(false);
  const [smsNotice, setSmsNotice] = useState("");
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [pawVerified, setPawVerified] = useState(false);
  const [error, setError] = useState("");
  const [banDialogReason, setBanDialogReason] = useState("");
  const [busy, setBusy] = useState(false);

  function handleAuthError(err: unknown, fallback: string) {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.startsWith("ACCOUNT_DISABLED::")) {
      setError("");
      setBanDialogReason(msg.slice("ACCOUNT_DISABLED::".length) || "账号存在安全风控异常，已被系统封禁");
      return;
    }
    if (msg === "Your orgnazition has been disabled.") {
      setError("");
      setBanDialogReason("账号存在安全风控异常，已被系统封禁");
      return;
    }
    setError(msg);
  }

  useEffect(() => {
    if (smsCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setSmsCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [smsCooldown]);

  const handleQueryMethods = useCallback(async (targetUser: string) => {
    const u = targetUser.trim();
    if (!u) return;
    setError("");
    setBusy(true);
    try {
      const res = await api.queryAuthMethods(u);
      setQueriedUser({
        username: res.data.username,
        methods: res.data.methods,
      });
      setActiveMethod(res.data.default_method || res.data.methods[0]?.code || "password");
      setCredential("");
      setSmsToken("");
      setSmsNotice("");
      setBehaviorResetKey((k) => k + 1);
    } catch (err) {
      setQueriedUser(null);
      setError(err instanceof Error ? err.message : "查询认证方式失败");
    } finally {
      setBusy(false);
    }
  }, []);

  // 若曾登录成功过（特别是 token 失效跳回登录页），自动填充上次用户名并查询认证方式
  useEffect(() => {
    const last = getLastUsername();
    const isExpired =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("expired") === "1";

    if (isExpired) {
      setExpiredNotice(true);
    }
    if (last) {
      setUsername(last);
      void handleQueryMethods(last);
    }
  }, [handleQueryMethods]);

  async function handleSendSms(challengeId: string, behaviorProof: BehaviorProofPayload) {
    if (!queriedUser || !pawVerified || smsCooldown > 0 || smsSending) return;
    setError("");
    setSmsNotice("");
    setSmsSending(true);
    try {
      const res = await api.sendSmsCode({
        username: queriedUser.username,
        challenge_id: challengeId,
        behavior_proof: behaviorProof,
      });
      setSmsToken(res.data.sms_token);
      setSmsCooldown(res.data.cooldown || 60);
      setSmsNotice(`验证码已发送至 ${res.data.masked_phone}`);
    } catch (err) {
      handleAuthError(err, "发送失败，请重试");
      setBehaviorResetKey((k) => k + 1);
    } finally {
      setSmsSending(false);
    }
  }

  async function handleMethodLogin() {
    if (!queriedUser) return;
    setError("");
    setBusy(true);
    try {
      await loginByMethod(queriedUser.username, activeMethod, credential, smsToken);
      router.push("/");
    } catch (err) {
      handleAuthError(err, "认证失败");
    } finally {
      setBusy(false);
    }
  }

  const currentMethodMeta = queriedUser?.methods.find((m) => m.code === activeMethod);

  return (
    <div className="relative min-h-screen w-full overflow-hidden">
      {/* 全屏登录背景图 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={LOGIN_BG_URL}
        alt="DICT Horizon 登录背景"
        referrerPolicy="no-referrer"
        className="fixed inset-0 h-full w-full object-cover object-center"
      />
      <div className="fixed inset-0 bg-gradient-to-br from-slate-950/35 via-slate-900/20 to-blue-950/35 dark:from-slate-950/55 dark:via-slate-950/40 dark:to-slate-900/55" />

      {/* 品牌标题与双语 Slogan（固定在上方深蓝夜空居中位置） */}
      <div className="ui-fade-in fixed left-1/2 top-[17vh] z-10 w-full max-w-2xl -translate-x-1/2 px-4 text-center text-white">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20 text-base font-bold text-white ring-1 ring-white/45 backdrop-blur-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] transition-transform duration-300 hover:scale-105">
          DH
        </div>
        <h1 className="text-3xl font-bold tracking-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)] sm:text-4xl">
          {BRAND.displayNameEn} | {BRAND.displayNameZh}
        </h1>
        <p className="mt-2 text-base font-medium text-white drop-shadow-[0_1px_8px_rgba(0,0,0,0.5)]">
          {BRAND.sloganZh}
        </p>
        <p className="mt-0.5 text-xs tracking-wide text-slate-100/90 drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)]">
          {BRAND.sloganEn}
        </p>
      </div>

      {/* 登录框：以红框中心（top 70vh, left 50%）为锚点，展开登录方式时从中心向四周对称平滑放大 */}
      <div className="fixed left-1/2 top-[68svh] sm:top-[70vh] z-20 flex w-full -translate-x-1/2 -translate-y-1/2 justify-center px-4">
        <div
          className={`origin-center w-full rounded-2xl border border-white/50 bg-white/40 text-slate-900 backdrop-blur-[5px] backdrop-saturate-150 shadow-[0_12px_40px_rgba(15,23,42,0.24),inset_0_1px_0_rgba(255,255,255,0.65)] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-white/20 dark:bg-slate-900/45 dark:text-slate-100 dark:shadow-[0_12px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.18)] ${
            queriedUser ? "max-w-xl p-5" : "max-w-lg p-3.5"
          }`}
        >
          {/* CatPaw WebAssembly 工作量证明安全护盾（通过前仅显示校验进度，通过后自动隐藏不提示） */}
          <CatPawShield onVerified={setPawVerified} />

          {pawVerified && (
            <div className="ui-fade-in">
              {expiredNotice && (
                <div className="ui-fade-in mb-3 rounded-lg border border-amber-300/60 bg-amber-50/75 px-3 py-1.5 text-xs text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-200">
                  登录令牌已失效，已自动填充上次登录账号，请重新验证。
                </div>
              )}

              {error && (
                <Alert
                  variant="destructive"
                  className="ui-scale-in mb-3 bg-rose-50/80 py-2 backdrop-blur-sm dark:bg-rose-950/70"
                >
                  <AlertDescription className="text-xs">{error}</AlertDescription>
                </Alert>
              )}

              {/* 第一步：扁长方形用户名输入框 */}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!queriedUser && pawVerified && username.trim() && !busy) {
                void handleQueryMethods(username);
              }
            }}
          >
            <Input
              className="h-10 flex-1 rounded-lg border-white/60 bg-white/60 px-3.5 text-sm text-slate-900 placeholder:text-slate-500 backdrop-blur-sm transition-all duration-200 focus:bg-white/80 dark:border-white/20 dark:bg-slate-950/50 dark:text-white dark:focus:bg-slate-950/75"
              placeholder="输入用户名，查询可用认证方式"
              autoComplete="username"
              enterKeyHint="next"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (queriedUser && e.target.value.trim() !== queriedUser.username) {
                  setQueriedUser(null);
                }
              }}
            />
            {queriedUser ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-10 shrink-0 touch-manipulation rounded-lg border-white/60 bg-white/55 px-3 text-xs transition-all duration-200 hover:bg-white/80 active:scale-95 dark:border-white/20 dark:bg-slate-900/55"
                onClick={() => {
                  setQueriedUser(null);
                  setCredential("");
                  setError("");
                }}
              >
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                换账号
              </Button>
            ) : (
              <Button
                type="submit"
                className="h-10 shrink-0 touch-manipulation rounded-lg px-4 text-sm shadow-sm transition-all duration-200 active:scale-95"
                disabled={busy || !pawVerified || !username.trim()}
              >
                {busy ? "查询中..." : "下一步"}
                <ArrowRight className="ml-1 h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Button>
            )}
          </form>

          {/* 第二步：两段式平滑展开认证方式区域（外层盒子先展开，内部认证方式渐变显现） */}
          <div className="ui-expand-box" data-open={Boolean(queriedUser)}>
            <div className="ui-expand-inner">
              {queriedUser && (
                <div className="mt-3.5 space-y-3 border-t border-white/35 pt-3.5 dark:border-white/15">
                  <div className="text-center text-xs font-medium text-slate-700 dark:text-slate-300">
                    选择认证方式
                  </div>

                  <div className="flex flex-wrap justify-center gap-2">
                    {queriedUser.methods.map((m) => {
                      const Icon = METHOD_ICON[m.code] || KeyRound;
                      const active = activeMethod === m.code;
                      return (
                        <button
                          key={m.code}
                          type="button"
                          onClick={() => {
                            setActiveMethod(m.code);
                            setCredential("");
                            setError("");
                          }}
                          className={`flex min-w-[88px] flex-1 max-w-[120px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-all duration-200 active:scale-95 ${
                            active
                              ? "border-slate-900 bg-slate-900 text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-900"
                              : "border-white/50 bg-white/45 text-slate-800 hover:-translate-y-0.5 hover:bg-white/70 dark:border-white/15 dark:bg-slate-950/40 dark:text-slate-200 dark:hover:bg-slate-800/60"
                          }`}
                        >
                          <Icon className="h-5 w-5 shrink-0" />
                          <span className="text-[11px] font-medium leading-tight">
                            {m.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div key={`panel-${activeMethod}`} className="ui-fade-in">
                    {/* 短信验证码（PoW + 键鼠/触控行为轨迹验证） */}
                    {activeMethod === "sms" && (
                      <div className="space-y-2.5">
                        <BehaviorCaptcha
                          disabled={!pawVerified}
                          sending={smsSending}
                          cooldown={smsCooldown}
                          resetSignal={behaviorResetKey}
                          onComplete={(cid, proof) => void handleSendSms(cid, proof)}
                        />

                        {smsNotice && (
                          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            {smsNotice}
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <Input
                            className="h-10 flex-1 rounded-lg border-white/60 bg-white/60 font-mono text-sm transition-all duration-200 dark:border-white/20 dark:bg-slate-950/50"
                            placeholder="输入 6 位短信验证码"
                            inputMode="numeric"
                            maxLength={6}
                            value={credential}
                            onChange={(e) => setCredential(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleMethodLogin();
                            }}
                          />
                          <Button
                            className="h-10 shrink-0 touch-manipulation rounded-lg px-5 transition-all duration-200 active:scale-95"
                            disabled={busy || !credential.trim() || !smsToken}
                            onClick={() => void handleMethodLogin()}
                          >
                            登录
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* 微信扫码 */}
                    {activeMethod === "wechat_qr" && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/45 bg-white/45 p-3 dark:border-white/15 dark:bg-slate-950/40">
                        <div className="flex items-center gap-3">
                          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white text-slate-900 shadow-sm">
                            <QrCode className="h-8 w-8" />
                          </div>
                          <div className="text-xs font-semibold">微信扫码登录</div>
                        </div>
                      </div>
                    )}

                    {/* Passkey */}
                    {activeMethod === "passkey" && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/45 bg-white/45 p-3 dark:border-white/15 dark:bg-slate-950/40">
                        <div className="flex items-center gap-2.5 text-xs font-semibold">
                          <Fingerprint className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                          <span>Passkey 通行密钥</span>
                        </div>
                        <Button
                          size="sm"
                          className="touch-manipulation transition-all duration-200 active:scale-95"
                          disabled={busy}
                          onClick={() => void handleMethodLogin()}
                        >
                          验证并登录
                        </Button>
                      </div>
                    )}

                    {/* 激活码 */}
                    {activeMethod === "activation_code" && (
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-10 flex-1 rounded-lg border-white/60 bg-white/60 font-mono text-sm uppercase transition-all duration-200 dark:border-white/20 dark:bg-slate-950/50"
                          placeholder="输入一次性激活码"
                          value={credential}
                          onChange={(e) => setCredential(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleMethodLogin();
                          }}
                        />
                        <Button
                          className="h-10 shrink-0 touch-manipulation rounded-lg px-5 transition-all duration-200 active:scale-95"
                          disabled={busy || !credential.trim()}
                          onClick={() => void handleMethodLogin()}
                        >
                          激活登录
                        </Button>
                      </div>
                    )}

                    {/* 账号密码 */}
                    {activeMethod === "password" && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="password"
                          className="h-10 flex-1 rounded-lg border-white/60 bg-white/60 text-sm transition-all duration-200 dark:border-white/20 dark:bg-slate-950/50"
                          placeholder="输入登录密码"
                          value={credential}
                          onChange={(e) => setCredential(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleMethodLogin();
                          }}
                        />
                        <Button
                          className="h-10 shrink-0 rounded-lg px-5 transition-all duration-200 active:scale-95"
                          disabled={busy || !credential}
                          onClick={() => void handleMethodLogin()}
                        >
                          登录
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
            </div>
          )}
        </div>
      </div>

      {/* 左下角低调版本标签（Git Commit） */}
      <Badge
        variant="outline"
        title={`Git Commit: ${APP_VERSION}`}
        className="pointer-events-none fixed bottom-3 left-4 z-10 h-5 border-white/15 bg-black/15 px-2 font-mono text-[10px] font-normal text-white/55 backdrop-blur-[2px]"
      >
        {APP_VERSION}
      </Badge>

      {/* 账号封禁弹窗提示（展示具体封禁原因） */}
      <AlertDialog
        open={Boolean(banDialogReason)}
        onOpenChange={(open) => {
          if (!open) setBanDialogReason("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>无法登录 · 账号已被封禁</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 pt-1 text-left">
              <span className="block text-foreground">{banDialogReason}</span>
              <span className="block text-xs text-muted-foreground">
                如有疑问，请联系系统管理员核查并解除封禁。
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setBanDialogReason("")}>
              我知道了
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
