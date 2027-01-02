"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Loader2, PlugZap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/lib/api";

export function RemoteMcpCard() {
  const [issuing, setIssuing] = useState(false);
  const [token, setToken] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-domain.example.com";
  const mcpUrl = `${origin}/api/v1/mcp`;

  const configJson = JSON.stringify(
    {
      mcpServers: {
        horizon: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || "dhp_点击上方按钮生成只读令牌"}`,
          },
        },
      },
    },
    null,
    2
  );

  async function handleIssue() {
    setIssuing(true);
    setErr("");
    try {
      const res = await api.issueMcpToken(30);
      setToken(res.data.token);
      setExpiresAt(res.data.expires_at);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "签发 MCP 令牌失败");
    } finally {
      setIssuing(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(configJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard error
    }
  }

  return (
    <Card className="border-blue-500/30 bg-blue-500/5">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <PlugZap className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              远程 MCP 对外只读接入（WorkBuddy / Cursor / Claude）
              <Badge variant="secondary" className="text-[10px]">
                Streamable HTTP
              </Badge>
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              Endpoint：<code className="font-mono">{mcpUrl}</code> · 严格继承本人账号 RBAC 权限，支持只读查询客户、项目、招标公告与行业动态
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={issuing} onClick={() => void handleIssue()}>
              {issuing ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              )}
              {token ? "重新签发只读令牌" : "生成 30 天只读令牌"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
              {copied ? (
                <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="mr-1.5 h-3.5 w-3.5" />
              )}
              {copied ? "已复制配置" : "复制 JSON 配置"}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 pt-0">
        {err && <div className="text-xs text-rose-600">{err}</div>}
        {expiresAt && (
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
            只读令牌已签发（有效期至 {expiresAt.replace("T", " ").slice(0, 16)} UTC），请妥善保管。
          </div>
        )}
        <pre className="app-scroll max-h-48 overflow-auto rounded-lg border border-border bg-background/90 p-3 font-mono text-[11px] leading-relaxed">
          {configJson}
        </pre>
      </CardContent>
    </Card>
  );
}
