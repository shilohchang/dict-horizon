"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Edit3,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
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
import { api, PermissionTreeNode, RoleItem } from "@/lib/api";

const DATA_SCOPE_OPTIONS = [
  { value: "all", label: "全部数据权限" },
  { value: "org_tree", label: "本部门及以下数据权限" },
  { value: "own_group", label: "本人管辖集团数据权限" },
  { value: "self", label: "仅本人数据权限" },
  { value: "system", label: "系统自动化任务权限" },
];

const DATA_SCOPE_MAP: Record<string, string> = Object.fromEntries(
  DATA_SCOPE_OPTIONS.map((o) => [o.value, o.label])
);

export default function RolesPage() {
  const { user, loading } = useAuth();
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permTree, setPermTree] = useState<PermissionTreeNode[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // 新增/编辑角色与权限树弹窗
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [fCode, setFCode] = useState("");
  const [fName, setFName] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fScope, setFScope] = useState("own_group");
  const [fPerms, setFPerms] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setErr("");
    try {
      const [rRes, pRes] = await Promise.all([api.roles(), api.permissionTree()]);
      setRoles(rRes.data);
      setPermTree(pRes.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载角色与权限树失败");
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const allPermCodes = useMemo(
    () => permTree.flatMap((m) => m.children.map((c) => c.code)),
    [permTree]
  );

  const filteredRoles = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.role_name.toLowerCase().includes(q) ||
        r.role_code.toLowerCase().includes(q)
    );
  }, [roles, searchQ]);

  function openCreate() {
    setEditingRole(null);
    setFCode("");
    setFName("");
    setFDesc("");
    setFScope("own_group");
    setFPerms(new Set());
    setDialogOpen(true);
  }

  function openEdit(r: RoleItem) {
    setEditingRole(r);
    setFCode(r.role_code);
    setFName(r.role_name);
    setFDesc(r.description || "");
    setFScope(r.data_scope || "own_group");
    if (r.permissions.includes("*")) {
      setFPerms(new Set(allPermCodes));
    } else {
      setFPerms(new Set(r.permissions));
    }
    setDialogOpen(true);
  }

  function togglePerm(code: string) {
    setFPerms((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  function toggleModule(mod: PermissionTreeNode) {
    const codes = mod.children.map((c) => c.code);
    const allChecked = codes.every((c) => fPerms.has(c));
    setFPerms((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        codes.forEach((c) => next.delete(c));
      } else {
        codes.forEach((c) => next.add(c));
      }
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const permsArr = Array.from(fPerms);
      if (editingRole) {
        await api.updateRole(editingRole.id, {
          role_name: fName.trim(),
          description: fDesc.trim(),
          data_scope: fScope,
          permissions: permsArr,
        });
        setMsg(`已更新角色「${fName.trim()}」权限配置`);
      } else {
        await api.createRole({
          role_code: fCode.trim(),
          role_name: fName.trim(),
          description: fDesc.trim(),
          data_scope: fScope,
          permissions: permsArr,
        });
        setMsg(`已新增角色「${fName.trim()}」`);
      }
      setDialogOpen(false);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存角色失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setErr("");
    setMsg("");
    try {
      await api.deleteRole(deleteTarget.id);
      setMsg(`已删除角色「${deleteTarget.role_name}」`);
      setDeleteTarget(null);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "删除角色失败");
      setDeleteTarget(null);
    }
  }

  if (loading) return <div className="p-8 text-sm text-muted-foreground">加载中...</div>;
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="h-4 w-4" />
            请先登录
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button render={<Link href="/login" />}>前往登录</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <KeyRound className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          角色与权限
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-48 text-xs"
            placeholder="搜索角色名称或编码..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新
          </Button>
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            新增角色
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

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead>角色名称</TableHead>
                <TableHead className="w-40">权限字符</TableHead>
                <TableHead className="w-44">数据范围</TableHead>
                <TableHead className="w-24">菜单权限</TableHead>
                <TableHead className="w-20">用户数</TableHead>
                <TableHead className="w-44 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRoles.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="font-medium">{r.role_name}</div>
                    {r.description && (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {r.description}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {r.role_code}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[11px]">
                      {DATA_SCOPE_MAP[r.data_scope] || r.data_scope}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {r.permissions.includes("*")
                      ? "全部权限"
                      : `${r.permissions.length} 项`}
                  </TableCell>
                  <TableCell className="text-xs">{r.user_count ?? 0}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="xs" variant="ghost" onClick={() => openEdit(r)}>
                        <Edit3 className="mr-0.5 h-3 w-3" />
                        分配权限
                      </Button>
                      {r.role_code !== "sys_admin" && r.role_code !== "system_bot" && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-rose-600 hover:text-rose-700"
                          onClick={() => setDeleteTarget(r)}
                        >
                          <Trash2 className="mr-0.5 h-3 w-3" />
                          删除
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* 新增/编辑角色与权限树弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              {editingRole ? `分配权限 · ${editingRole.role_name}` : "新增角色"}
            </DialogTitle>
          </DialogHeader>

          <div className="app-scroll max-h-[65vh] space-y-3.5 overflow-y-auto pr-1 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-medium">角色名称</label>
                <Input
                  className="h-8 text-xs"
                  placeholder="请输入角色名称"
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">权限字符</label>
                <Input
                  className="h-8 font-mono text-xs"
                  disabled={Boolean(editingRole)}
                  placeholder="如 biz_auditor"
                  value={fCode}
                  onChange={(e) => setFCode(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-medium">数据权限范围</label>
                <Select
                  value={fScope}
                  onValueChange={(v) => {
                    if (v) setFScope(v);
                  }}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DATA_SCOPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-medium">角色描述</label>
                <Input
                  className="h-8 text-xs"
                  placeholder="选填"
                  value={fDesc}
                  onChange={(e) => setFDesc(e.target.value)}
                />
              </div>
            </div>

            {/* 若依风格菜单权限勾选树 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium">菜单与功能权限</span>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setFPerms(new Set(allPermCodes))}
                  >
                    全选
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setFPerms(new Set())}
                  >
                    清空
                  </Button>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3">
                {permTree.map((mod) => {
                  const modCodes = mod.children.map((c) => c.code);
                  const checkedCount = modCodes.filter((c) => fPerms.has(c)).length;
                  const allChecked = modCodes.length > 0 && checkedCount === modCodes.length;
                  return (
                    <div
                      key={mod.module}
                      className="rounded-md border border-border/60 bg-muted/20 p-2.5"
                    >
                      <label className="flex cursor-pointer items-center justify-between font-medium">
                        <span className="flex items-center gap-2">
                          <Checkbox
                            checked={allChecked}
                            onCheckedChange={() => toggleModule(mod)}
                          />
                          <span>{mod.label}</span>
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {checkedCount}/{modCodes.length}
                        </span>
                      </label>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 pl-6">
                        {mod.children.map((child) => (
                          <label
                            key={child.code}
                            className="flex cursor-pointer items-center gap-2 text-muted-foreground hover:text-foreground"
                          >
                            <Checkbox
                              checked={fPerms.has(child.code)}
                              onCheckedChange={() => togglePerm(child.code)}
                            />
                            <span>{child.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={saving || !fName.trim() || (!editingRole && !fCode.trim())}
              onClick={() => void handleSave()}
            >
              {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除角色确认弹窗 */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除角色</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除角色「{deleteTarget?.role_name}」吗？若仍有用户关联该角色将无法删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmDelete()}>
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
