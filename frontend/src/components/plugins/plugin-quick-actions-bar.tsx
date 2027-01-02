"use client";

import { useEffect, useState } from "react";
import {
  Loader2,
  Newspaper,
  Play,
  Radar,
  RefreshCw,
  Sparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { api, PluginQuickActionItem } from "@/lib/api";

const ACTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  refresh: RefreshCw,
  radar: Radar,
  newspaper: Newspaper,
  sparkles: Sparkles,
  play: Play,
};

interface PluginQuickActionsBarProps {
  mountTarget: string;
  onSuccess?: (summary: string) => void;
  onError?: (err: string) => void;
}

/**
 * 跨模块插件快捷操作挂载栏：
 * 自动读取已启用插件中 mount_target 匹配当前页面的快捷操作，以按钮形式直接展示在业务模块顶部。
 */
export function PluginQuickActionsBar({
  mountTarget,
  onSuccess,
  onError,
}: PluginQuickActionsBarProps) {
  const [actions, setActions] = useState<PluginQuickActionItem[]>([]);
  const [runningKey, setRunningKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .pluginQuickActions(mountTarget)
      .then((res) => {
        if (active) setActions(res.data || []);
      })
      .catch(() => {
        if (active) setActions([]);
      });
    return () => {
      active = false;
    };
  }, [mountTarget]);

  if (actions.length === 0) return null;

  async function trigger(a: PluginQuickActionItem) {
    const key = `${a.plugin_id}:${a.action_id}`;
    setRunningKey(key);
    try {
      const res = await api.runPluginQuickAction(a.plugin_id, a.action_id);
      onSuccess?.(res.data.summary || `「${a.label}」执行完成`);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : `执行「${a.label}」失败`);
    } finally {
      setRunningKey(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map((a) => {
        const key = `${a.plugin_id}:${a.action_id}`;
        const Icon = ACTION_ICONS[a.icon] || Play;
        const busy = runningKey === key;
        return (
          <Button
            key={key}
            size="sm"
            variant="secondary"
            disabled={runningKey !== null}
            title={`${a.plugin_name} · ${a.description || a.label}`}
            onClick={() => void trigger(a)}
          >
            {busy ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Icon className="mr-1.5 h-3.5 w-3.5" />
            )}
            {busy ? "执行中..." : a.label}
          </Button>
        );
      })}
    </div>
  );
}
