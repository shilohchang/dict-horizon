"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Edit3,
  Loader2,
  Lock,
  Network,
  Plus,
  RefreshCw,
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
import { api, OrgItem } from "@/lib/api";

interface OrgTreeNode extends OrgItem {
  children: OrgTreeNode[];
  depth: number;
}

function buildTree(list: OrgItem[]): OrgTreeNode[] {
  const map = new Map<number, OrgTreeNode>();
  list.forEach((o) => map.set(o.id, { ...o, children: [], depth: 0 }));
  const roots: OrgTreeNode[] = [];
  map.forEach((node) => {
    if (node.parent_id && map.has(node.parent_id)) {
      map.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  const assignDepth = (nodes: OrgTreeNode[], d: number) => {
    nodes.forEach((n) => {
      n.depth = d;
      assignDepth(n.children, d + 1);
    });
  };
  assignDepth(roots, 0);
  return roots;
}

export default function DepartmentsPage() {
  const { user, loading } = useAuth();
  const [orgs, setOrgs] = useState<OrgItem[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // 新增/编辑弹窗
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<OrgItem | null>(null);
  const [fParentId, setFParentId] = useState<string>("0");
  const [fCode, setFCode] = useState("");
  const [fName, setFName] = useState("");
  const [fLevel, setFLevel] = useState("4");
  const [fRegion, setFRegion] = useState("");
  const [fStatus, setFStatus] = useState("active");
  const [saving, setSaving] = useState(false);

  // 删除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<OrgItem | null>(null);

  const loadOrgs = useCallback(async () => {
    if (!user) return;
    setErr("");
    try {
      const res = await api.orgs();
      setOrgs(res.data);
      setExpandedIds(new Set(res.data.map((o) => o.id)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "加载部门失败");
    }
  }, [user]);

  useEffect(() => {
    void loadOrgs();
  }, [loadOrgs]);

  const treeRoots = useMemo(() => buildTree(orgs), [orgs]);

  const visibleRows = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const out: OrgTreeNode[] = [];
    const walk = (nodes: OrgTreeNode[]) => {
      for (const n of nodes) {
        const matchQ =
          !q ||
          n.org_name.toLowerCase().includes(q) ||
          n.org_code.toLowerCase().includes(q) ||
          n.region.toLowerCase().includes(q);
        const matchStatus = statusFilter === "all" || n.status === statusFilter;
        if (q || statusFilter !== "all") {
          if (matchQ && matchStatus) out.push(n);
          walk(n.children);
        } else {
          out.push(n);
          if (expandedIds.has(n.id)) {
            walk(n.children);
          }
        }
      }
    };
    walk(treeRoots);
    return out;
  }, [treeRoots, expandedIds, searchQ, statusFilter]);

  function toggleExpand(id: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleExpandAll() {
    if (expandedIds.size >= orgs.length) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(orgs.map((o) => o.id)));
    }
  }

  function openCreate(parent?: OrgItem) {
    setEditingOrg(null);
    setFParentId(parent ? String(parent.id) : "0");
    setFCode("");
    setFName("");
    setFLevel(parent ? String(parent.org_level + 1) : "3");
    setFRegion(parent?.region || "");
    setFStatus("active");
    setDialogOpen(true);
  }

  function openEdit(org: OrgItem) {
    setEditingOrg(org);
    setFParentId(org.parent_id ? String(org.parent_id) : "0");
    setFCode(org.org_code);
    setFName(org.org_name);
    setFLevel(String(org.org_level));
    setFRegion(org.region || "");
    setFStatus(org.status || "active");
    setDialogOpen(true);
  }

  async function handleSave() {
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const pid = fParentId === "0" ? null : Number(fParentId);
      if (editingOrg) {
        await api.updateOrg(editingOrg.id, {
          parent_id: pid ?? 0,
          org_name: fName.trim(),
          org_level: Number(fLevel) || 3,
          region: fRegion.trim(),
          status: fStatus,
        });
        setMsg(`已更新部门「${fName.trim()}」`);
      } else {
        await api.createOrg({
          parent_id: pid,
          org_code: fCode.trim(),
          org_name: fName.trim(),
          org_level: Number(fLevel) || 4,
          region: fRegion.trim(),
          status: fStatus,
        });
        setMsg(`已新增部门「${fName.trim()}」`);
      }
      setDialogOpen(false);
      await loadOrgs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setErr("");
    setMsg("");
    try {
      await api.deleteOrg(deleteTarget.id);
      setMsg(`已删除部门「${deleteTarget.org_name}」`);
      setDeleteTarget(null);
      await loadOrgs();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "删除失败");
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
          <Network className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          部门管理
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-48 text-xs"
            placeholder="搜索部门名称或编码..."
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              if (v) setStatusFilter(v);
            }}
          >
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              <SelectItem value="active">正常</SelectItem>
              <SelectItem value="disabled">停用</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={toggleExpandAll}>
            <ChevronsDownUp className="mr-1.5 h-3.5 w-3.5" />
            展开/折叠
          </Button>
          <Button size="sm" variant="outline" onClick={() => void loadOrgs()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            刷新
          </Button>
          <Button size="sm" onClick={() => openCreate()}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            新增部门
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
                <TableHead>部门名称</TableHead>
                <TableHead className="w-36">部门编码</TableHead>
                <TableHead className="w-24">层级</TableHead>
                <TableHead className="w-28">区域</TableHead>
                <TableHead className="w-20">成员</TableHead>
                <TableHead className="w-20">状态</TableHead>
                <TableHead className="w-48 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    暂无匹配的部门数据
                  </TableCell>
                </TableRow>
              ) : (
                visibleRows.map((node) => {
                  const hasChildren = node.children.length > 0;
                  const isExpanded = expandedIds.has(node.id);
                  return (
                    <TableRow key={node.id}>
                      <TableCell>
                        <div
                          className="flex items-center gap-1.5 font-medium"
                          style={{ paddingLeft: `${node.depth * 20}px` }}
                        >
                          {hasChildren ? (
                            <button
                              type="button"
                              onClick={() => toggleExpand(node.id)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="inline-block w-4" />
                          )}
                          <span>{node.org_name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {node.org_code}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {node.org_level} 级
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{node.region || "-"}</TableCell>
                      <TableCell className="text-xs">{node.user_count ?? 0}</TableCell>
                      <TableCell>
                        <Badge
                          variant={node.status === "active" ? "default" : "secondary"}
                          className={
                            node.status === "active"
                              ? "bg-emerald-600 text-[10px] text-white hover:bg-emerald-600"
                              : "text-[10px]"
                          }
                        >
                          {node.status === "active" ? "正常" : "停用"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => openCreate(node)}
                          >
                            <Plus className="mr-0.5 h-3 w-3" />
                            新增
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => openEdit(node)}
                          >
                            <Edit3 className="mr-0.5 h-3 w-3" />
                            修改
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="text-rose-600 hover:text-rose-700"
                            onClick={() => setDeleteTarget(node)}
                          >
                            <Trash2 className="mr-0.5 h-3 w-3" />
                            删除
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* 新增/编辑部门弹窗 */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">
              {editingOrg ? "修改部门" : "新增部门"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium">上级部门</label>
              <Select
                value={fParentId}
                onValueChange={(v) => {
                  if (v) setFParentId(v);
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">无（顶级部门）</SelectItem>
                  {orgs
                    .filter((o) => !editingOrg || o.id !== editingOrg.id)
                    .map((o) => (
                      <SelectItem key={o.id} value={String(o.id)}>
                        {o.org_name} ({o.org_code})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium">部门名称</label>
              <Input
                className="h-8 text-xs"
                placeholder="请输入部门名称"
                value={fName}
                onChange={(e) => setFName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">部门编码</label>
              <Input
                className="h-8 font-mono text-xs"
                disabled={Boolean(editingOrg)}
                placeholder="如 DEPT_01"
                value={fCode}
                onChange={(e) => setFCode(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-medium">机构层级</label>
                <Input
                  type="number"
                  className="h-8 text-xs"
                  value={fLevel}
                  onChange={(e) => setFLevel(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">所属区域</label>
                <Input
                  className="h-8 text-xs"
                  placeholder="选填"
                  value={fRegion}
                  onChange={(e) => setFRegion(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium">状态</label>
              <Select
                value={fStatus}
                onValueChange={(v) => {
                  if (v) setFStatus(v);
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">正常</SelectItem>
                  <SelectItem value="disabled">停用</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={saving || !fName.trim() || (!editingOrg && !fCode.trim())}
              onClick={() => void handleSave()}
            >
              {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除部门</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除部门「{deleteTarget?.org_name}」吗？若存在下级部门或成员将无法删除。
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
