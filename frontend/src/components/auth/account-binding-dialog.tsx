"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Loader2,
  MessageSquareCode,
  Phone,
  Plus,
  Settings2,
  ShieldAlert,
  Trash2,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { isWebAuthnSupported, registerPasskeyWithBrowser } from "@/lib/webauthn";

interface PasskeyItem {
  id: number;
  credential_id: string;
  device_label: string;
  transports: string[];
  sign_count: number;
  last_used_at: string | null;
  created_at: string | null;
}

export function AccountBindingDialog() {
  const { user, refreshMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [forced, setForced] = useState(false);

  const [phone, setPhone] = useState("");
  const [wechatId, setWechatId] = useState("");
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [passkeyLabel, setPasskeyLabel] = useState("本机 Windows Hello / Passkey");
  const [bindingPasskey, setBindingPasskey] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadBindings = useCallback(async () => {
    if (!user) return;
    try {
      const [bRes, pkRes] = await Promise.all([
        api.authBindings(),
        api.passkeyCredentials(),
      ]);
      setPhone(bRes.data.phone || "");
      setWechatId(bRes.data.wechat_id || "");
      setPasskeys(pkRes.data);
      setNewPassword("");
      setConfirmPassword("");
      if (bRes.data.must_bind_auth_method) {
        setForced(true);
        setOpen(true);
      } else {
        setForced(false);
      }
    } catch {
      // ignore transient load error
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    if (user.must_bind_auth_method) {
      setForced(true);
      setOpen(true);
    }
    void loadBindings();
  }, [user, loadBindings]);

  async function handleBindPasskey() {
    setErr("");
    setMsg("");
    setBindingPasskey(true);
    try {
      const res = await registerPasskeyWithBrowser(passkeyLabel);
      setMsg(`已成功绑定本机 Passkey：「${res.data.device_label}」`);
      setForced(false);
      await loadBindings();
      await refreshMe();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Passkey 绑定失败");
    } finally {
      setBindingPasskey(false);
    }
  }

  async function handleRemovePasskey(credId: number, label: string) {
    setErr("");
    setMsg("");
    try {
      await api.deletePasskeyCredential(credId);
      setMsg(`已移除 Passkey「${label}」`);
      await loadBindings();
      await refreshMe();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "移除 Passkey 失败");
    }
  }

  async function handleSave() {
    setErr("");
    setMsg("");

    if (newPassword.trim()) {
      if (newPassword.trim().length < 6) {
        setErr("新密码长度不能少于 6 位");
        return;
      }
      if (newPassword !== confirmPassword) {
        setErr("两次输入的新密码不一致");
        return;
      }
    }

    const hasAnyMethod = Boolean(
      phone.trim() || wechatId.trim() || passkeys.length > 0 || newPassword.trim()
    );
    if (forced && !hasAnyMethod) {
      setErr("通过激活码登录后，必须至少绑定一种登录方式（手机号、微信号、Passkey 或设置新密码）");
      return;
    }

    setSaving(true);
    try {
      await api.updateAuthBindings({
        phone: phone.trim(),
        wechat_id: wechatId.trim(),
        passkey_enabled: passkeys.length > 0,
        new_password: newPassword.trim() || undefined,
      });
      setForced(false);
      setNewPassword("");
      setConfirmPassword("");
      setMsg("账号绑定设置已保存");
      await refreshMe();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存账号绑定设置失败");
    } finally {
      setSaving(false);
    }
  }

  if (!user) return null;

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setMsg("");
          setErr("");
          void loadBindings();
          setOpen(true);
        }}
        className={
          forced
            ? "border-amber-500 text-amber-600 dark:text-amber-400"
            : ""
        }
      >
        <Settings2 className="mr-1.5 h-3.5 w-3.5" />
        账号绑定
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (forced && !next) return;
          setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-lg" showCloseButton={!forced}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-blue-600" />
              账号绑定与登录方式设置
              {forced && (
                <Badge className="bg-amber-500 text-[10px] text-white">首次激活必设</Badge>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs">
              当前账号：{user.display_name}（{user.username}），可绑定手机号、微信号、Passkey 通行密钥或修改密码。
            </DialogDescription>
          </DialogHeader>

          <div className="app-scroll max-h-[70vh] space-y-3.5 overflow-y-auto pr-1 text-xs">
            {forced && (
              <Alert className="border-amber-400/70 bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                <AlertTitle>请设置后续登录方式</AlertTitle>
                <AlertDescription className="text-xs">
                  您当前通过一次性激活码登录（该激活码已立即失效）。请至少绑定以下任意一种方式，保存后方可继续使用系统。
                </AlertDescription>
              </Alert>
            )}

            {msg && (
              <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4" />
                <AlertDescription>{msg}</AlertDescription>
              </Alert>
            )}
            {err && (
              <Alert variant="destructive">
                <AlertDescription>{err}</AlertDescription>
              </Alert>
            )}

            {/* 1. 绑定手机号 */}
            <div className="space-y-1.5 rounded-lg border border-border p-3">
              <label className="flex items-center gap-1.5 font-semibold">
                <Phone className="h-3.5 w-3.5 text-blue-600" />
                绑定手机号（用于短信验证码登录）
              </label>
              <Input
                className="h-8 text-xs"
                placeholder="输入 11 位手机号，如 13800138000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            {/* 2. 真实 WebAuthn Passkey 绑定与设备管理 */}
            <div className="space-y-2.5 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Fingerprint className="h-3.5 w-3.5 text-indigo-600" />
                  Passkey 通行密钥（WebAuthn 硬件/生物识别）
                </div>
                <Badge variant="secondary" className="text-[10px]">
                  已绑定 {passkeys.length} 台
                </Badge>
              </div>

              {passkeys.length > 0 && (
                <div className="space-y-1.5">
                  {passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">
                          {pk.device_label}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          绑定于 {pk.created_at ? pk.created_at.slice(0, 10) : "-"}
                          {pk.last_used_at
                            ? ` · 最近使用 ${pk.last_used_at.slice(0, 10)}`
                            : ""}
                        </div>
                      </div>
                      <Button
                        size="xs"
                        variant="ghost"
                        className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                        onClick={() => void handleRemovePasskey(pk.id, pk.device_label)}
                        title="移除此 Passkey"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <Input
                  className="h-8 flex-1 text-xs"
                  placeholder="设备备注名（如：办公电脑 Windows Hello）"
                  value={passkeyLabel}
                  onChange={(e) => setPasskeyLabel(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bindingPasskey || !isWebAuthnSupported()}
                  onClick={() => void handleBindPasskey()}
                >
                  {bindingPasskey ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="mr-1 h-3.5 w-3.5" />
                  )}
                  {bindingPasskey ? "等待验证..." : "绑定本机 Passkey"}
                </Button>
              </div>
              {!isWebAuthnSupported() && (
                <p className="text-[11px] text-amber-600">
                  当前环境不支持 WebAuthn，请在 localhost 或 HTTPS 下使用 Chrome/Edge。
                </p>
              )}
            </div>

            {/* 3. 绑定微信号 */}
            <div className="space-y-1.5 rounded-lg border border-border p-3">
              <label className="flex items-center gap-1.5 font-semibold">
                <MessageSquareCode className="h-3.5 w-3.5 text-emerald-600" />
                绑定微信号 / 企业微信（用于微信扫码登录）
              </label>
              <Input
                className="h-8 text-xs"
                placeholder="输入微信号或企业微信账号"
                value={wechatId}
                onChange={(e) => setWechatId(e.target.value)}
              />
            </div>

            {/* 4. 修改登录密码 */}
            <div className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-1.5 font-semibold">
                <KeyRound className="h-3.5 w-3.5 text-amber-600" />
                修改登录密码（留空则不修改）
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  type="password"
                  className="h-8 text-xs"
                  placeholder="输入新密码（至少 6 位）"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <Input
                  type="password"
                  className="h-8 text-xs"
                  placeholder="再次确认新密码"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {!forced && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOpen(false)}
                >
                  关闭
                </Button>
              )}
              <Button size="sm" disabled={saving} onClick={() => void handleSave()}>
                {saving ? "正在保存..." : forced ? "保存并解锁系统" : "保存绑定设置"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
