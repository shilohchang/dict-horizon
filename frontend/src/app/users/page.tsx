"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Edit3,
  Lock,
  Power,
  RefreshCw,
  ShieldAlert,
  Ticket,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { api, RoleItem, UserItem } from "@/lib/api";

interface OrgItem {
  id: number;
  org_name: string;
  region: string;
}

export default function UsersPage() {
  const { user, loading } = useAuth();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [orgs, setOrgs] = useState<OrgItem[]>([]);

  const [searchQ, setSearchQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserItem | null>(null);
  const [fUsername, setFUsername] = useState("");
  const [fDisplayName, setFDisplayName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fPassword, setFPassword] = useState("");
  const [fRoleCode, setFRoleCode] = useState("account_manager");
  const [fOrgId, setFOrgId] = useState("none");
  const [saving, setSaving] = useState(false);

  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadAll = useCallback(async () => {
    if (!user) return;
    setErr("");
    try {
      const [uRes, rRes, oRes] = await Promise.all([
        api.users(),
        api.roles(),
        api.orgs(),
      ]);
      setUsers(uRes.data);
      setRoles(rRes.data);
      setOrgs(oRes.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载用户列表失败（需管理员权限）");
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openCreateDialog() {
    setEditingUser(null);
    setFUsername("");
    setFDisplayName("");
    setFEmail("");
    setFPassword("Horizon@2026");
    setFRoleCode("account_manager");
    setFOrgId(orgs[0] ? String(orgs[0].id) : "none");
    setDialogOpen(true);
  }

  function openEditDialog(u: UserItem) {
    setEditingUser(u);
    setFUsername(u.username);
    setFDisplayName(u.display_name);
    setFEmail(u.email || "");
    setFPassword("");
    setFRoleCode(u.role_codes[0] || "account_manager");
    setFOrgId(u.org_id ? String(u.org_id) : "none");
    setDialogOpen(true);
  }

  async function handleSubmit() {
    setErr("");
    setMsg("");
    if (!fDisplayName.trim()) {
      setErr("请填写用户姓名");
      return;
    }
    setSaving(true);
    try {
      const orgIdNum = fOrgId !== "none" ? Number(fOrgId) : null;
      if (editingUser) {
        await api.updateUser(editingUser.id, {
          display_name: fDisplayName.trim(),
          email: fEmail.trim(),
          org_id: orgIdNum ?? 0,
          role_code: fRoleCode,
          new_password: fPassword.trim() || undefined,
        });
        setMsg(`已更新用户「${fDisplayName.trim()}（${editingUser.username}）」`);
      } else {
        if (!fUsername.trim() || fPassword.trim().length < 6) {
          setErr("新增用户请填写用户名和至少 6 位初始密码");
          setSaving(false);
          return;
        }
        await api.createUser({
          username: fUsername.trim(),
          display_name: fDisplayName.trim(),
          password: fPassword.trim(),
          email: fEmail.trim(),
          org_id: orgIdNum,
          role_code: fRoleCode,
        });
        setMsg(`已创建用户「${fDisplayName.trim()}（${fUsername.trim()}）」`);
      }
      setDialogOpen(false);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存用户失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(u: UserItem) {
    setErr("");
    setMsg("");
    const nextStatus = u.status === "active" ? "disabled" : "active";
    try {
      await api.updateUserStatus(u.id, nextStatus);
      setMsg(`用户「${u.display_name}」已${nextStatus === "active" ? "启用" : "停用"}`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "切换状态失败");
    }
  }

  async function handleIssueCode(u: UserItem) {
    setErr("");
    setMsg("");
    try {
      const res = await api.issueActivationCode(u.id, 7);
      setMsg(
        `已为「${u.display_name}（${u.username}）」签发一次性激活码：${res.data.code}（使用一次即失效，7日内有效）`
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "签发激活码失败");
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    const u = deleteTarget;
    setDeleteTarget(null);
    setErr("");
    setMsg("");
    try {
      await api.deleteUser(u.id);
      setMsg(`已删除用户「${u.display_name}（${u.username}）」`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "删除用户失败");
    }
  }

  if (loading) return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录以访问用户管理
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  const kw = searchQ.trim().toLowerCase();
  const filtered = users.filter((u) => {
    if (roleFilter !== "all" && !u.role_codes.includes(roleFilter)) return false;
    if (statusFilter !== "all" && u.status !== statusFilter) return false;
    if (
      kw &&
      !u.username.toLowerCase().includes(kw) &&
      !u.display_name.toLowerCase().includes(kw) &&
      !(u.org_name || "").toLowerCase().includes(kw)
    ) {
      return false;
    }
    return true;
  });

  const activeCount = users.filter((u) => u.status === "active").length;
  const disabledCount = users.length - activeCount;
  const amCount = users.filter((u) => u.role_codes.includes("account_manager")).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Users className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            用户管理
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            系统账号维护、角色与机构分配、启停控制、密码重置与一次性激活码签发
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新
          </Button>
          <Button size="sm" onClick={openCreateDialog}>
            <UserPlus className="mr-1.5 h-3.5 w-3.5" />
            新增用户
          </Button>
        </div>
      </div>

      {/* KPI 统计卡 */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-slate-900 dark:border-l-slate-200">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">系统总账号数</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{users.length} 人</div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-emerald-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">正常启用账号</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-600">{activeCount} 人</div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-rose-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">已停用 / 封禁账号</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-rose-600">{disabledCount} 人</div>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-blue-600">
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">一线客户经理</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-600">{amCount} 人</div>
          </CardContent>
        </Card>
      </div>

      {msg && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>操作成功</AlertTitle>
          <AlertDescription className="font-mono text-xs">{msg}</AlertDescription>
        </Alert>
      )}
      {err && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>操作提示</AlertTitle>
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      )}

      {/* 用户列表卡片 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <CardTitle className="text-base">用户列表（{filtered.length}）</CardTitle>
              <CardDescription className="text-xs">
                支持按姓名/用户名检索、按角色和状态过滤
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-8 w-52 text-xs"
                placeholder="搜索用户名、姓名或机构..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              <Select
                value={roleFilter}
                onValueChange={(v) => {
                  if (v) setRoleFilter(v);
                }}
              >
                <SelectTrigger size="sm" className="h-8 w-36 text-xs">
                  <SelectValue placeholder="全部角色" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部角色</SelectItem>
                  {roles.map((r) => (
                    <SelectItem key={r.role_code} value={r.role_code}>
                      {r.role_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  if (v) setStatusFilter(v);
                }}
              >
                <SelectTrigger size="sm" className="h-8 w-28 text-xs">
                  <SelectValue placeholder="全部状态" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态</SelectItem>
                  <SelectItem value="active">正常</SelectItem>
                  <SelectItem value="disabled">已停用</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>用户名 / 姓名</TableHead>
                  <TableHead>所属机构</TableHead>
                  <TableHead>角色</TableHead>
                  <TableHead className="w-[90px]">状态</TableHead>
                  <TableHead className="w-[155px]">最近登录</TableHead>
                  <TableHead className="w-[260px] text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                      暂无匹配的用户记录
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((u) => {
                    const isBuiltIn = u.username === "admin" || u.username === "system_bot";
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="font-medium">{u.display_name}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            @{u.username}
                            {u.email ? ` · ${u.email}` : ""}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {u.org_name || "总部"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[11px]">
                            {u.role_names.join(" / ") || "未分配"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={u.status === "active" ? "default" : "destructive"}
                            className="text-[11px]"
                          >
                            {u.status === "active" ? "正常" : "已停用"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">
                          {u.last_login_at
                            ? u.last_login_at.slice(0, 19).replace("T", " ")
                            : "从未登录"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => openEditDialog(u)}
                            >
                              <Edit3 className="mr-1 h-3 w-3" />
                              编辑
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => void handleIssueCode(u)}
                              title="签发一次性激活码"
                            >
                              <Ticket className="mr-1 h-3 w-3" />
                              激活码
                            </Button>
                            {!isBuiltIn && (
                              <>
                                <Button
                                  size="xs"
                                  variant="outline"
                                  onClick={() => void handleToggleStatus(u)}
                                >
                                  <Power className="mr-1 h-3 w-3" />
                                  {u.status === "active" ? "停用" : "启用"}
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                                  onClick={() => setDeleteTarget(u)}
                                  title="删除用户"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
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

      {/* 新增 / 编辑用户弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingUser ? "编辑用户信息" : "新增系统用户"}</DialogTitle>
            <DialogDescription className="text-xs">
              {editingUser
                ? `修改 @${editingUser.username} 的姓名、角色、所属机构或重置登录密码`
                : "创建新账号并分配所属机构与角色权限"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium">用户名</label>
              <Input
                className="h-8 text-xs"
                disabled={Boolean(editingUser)}
                placeholder="英文字母/数字/下划线，如 user_01"
                value={fUsername}
                onChange={(e) => setFUsername(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">用户姓名</label>
              <Input
                className="h-8 text-xs"
                placeholder="请输入用户显示姓名"
                value={fDisplayName}
                onChange={(e) => setFDisplayName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">邮箱（选填）</label>
              <Input
                className="h-8 text-xs"
                placeholder="user@example.com"
                value={fEmail}
                onChange={(e) => setFEmail(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-medium">分配角色</label>
                <Select
                  value={fRoleCode}
                  onValueChange={(v) => {
                    if (v) setFRoleCode(v);
                  }}
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((r) => (
                      <SelectItem key={r.role_code} value={r.role_code}>
                        {r.role_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-medium">所属机构</label>
                <Select
                  value={fOrgId}
                  onValueChange={(v) => {
                    if (v) setFOrgId(v);
                  }}
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">总部（不限）</SelectItem>
                    {orgs.map((o) => (
                      <SelectItem key={o.id} value={String(o.id)}>
                        {o.org_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium">
                {editingUser ? "重置密码（留空不修改）" : "初始密码"}
              </label>
              <Input
                type="password"
                className="h-8 text-xs"
                placeholder={editingUser ? "输入新密码（至少 6 位）" : "默认 Horizon@2026"}
                value={fPassword}
                onChange={(e) => setFPassword(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setDialogOpen(false)}>
                取消
              </Button>
              <Button size="sm" disabled={saving} onClick={() => void handleSubmit()}>
                {saving ? "保存中..." : "保存"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 删除用户确认弹窗（shadcn/ui AlertDialog） */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除用户？</AlertDialogTitle>
            <AlertDialogDescription>
              即将永久删除账号「{deleteTarget?.display_name}（@{deleteTarget?.username}）」，该操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmDeleteUser()}
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
