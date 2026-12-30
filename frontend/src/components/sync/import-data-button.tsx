"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Puzzle,
  RefreshCw,
  UploadCloud,
} from "lucide-react";

import { useAuth } from "@/components/auth/auth-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, EXTENSION_DOWNLOAD_URL } from "@/lib/api";

const DICT4_URL =
  process.env.NEXT_PUBLIC_LEGACY_DICT_URL || "http://legacy-dict.internal:8080/bpc-react/";

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "尚未导入";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "尚未导入";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}天前`;
}

export function ImportDataButton() {
  const { user } = useAuth();
  const [extInstalled, setExtInstalled] = useState(false);
  const [extVersion, setExtVersion] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState("");
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const detectExtension = useCallback(() => {
    if (typeof document === "undefined") return;
    const attr = document.documentElement.getAttribute("data-dict-horizon-ext");
    if (attr) {
      setExtInstalled(true);
      setExtVersion(attr);
    } else {
      window.postMessage({ type: "DICT_HORIZON_PING_EXT" }, "*");
    }
  }, []);

  const fetchSyncStatus = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.dictSyncStatus();
      setLastSyncedAt(res.data.last_synced_at);
      setLastSummary(res.data.summary);
    } catch {
      // ignore if offline
    }
  }, [user]);

  useEffect(() => {
    detectExtension();
    const onReady = (e: Event) => {
      const ver = (e as CustomEvent<{ version?: string }>).detail?.version || "1.0.0";
      setExtInstalled(true);
      setExtVersion(ver);
    };
    const onFocus = () => {
      detectExtension();
      void fetchSyncStatus();
    };
    window.addEventListener("dict-horizon-ext-ready", onReady);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("dict-horizon-ext-ready", onReady);
      window.removeEventListener("focus", onFocus);
    };
  }, [detectExtension, fetchSyncStatus]);

  useEffect(() => {
    void fetchSyncStatus();
  }, [fetchSyncStatus]);

  function handleDownloadExtension() {
    setDownloading(true);
    const a = document.createElement("a");
    a.href = EXTENSION_DOWNLOAD_URL;
    a.download = "dict-horizon-sync-extension.zip";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => setDownloading(false), 1200);
  }

  const relativeLabel = formatRelativeTime(lastSyncedAt);

  return (
    <>
      <Button
        size="sm"
        variant={extInstalled ? "outline" : "destructive"}
        onClick={() => {
          detectExtension();
          void fetchSyncStatus();
          setOpen(true);
        }}
        className={
          extInstalled
            ? "gap-1.5 font-medium"
            : "gap-1.5 border border-destructive/60 bg-destructive/10 text-destructive hover:bg-destructive/20 dark:bg-destructive/20 dark:text-red-300"
        }
      >
        {extInstalled ? (
          <>
            <UploadCloud className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>导入数据</span>
            <span className="hidden text-[11px] font-normal text-muted-foreground sm:inline">
              · 上次 {relativeLabel}
            </span>
          </>
        ) : (
          <>
            <span className="h-2 w-2 animate-pulse rounded-full bg-destructive" />
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>导入数据</span>
            <span className="hidden text-[11px] font-semibold sm:inline">
              · 需安装浏览器插件
            </span>
          </>
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  extInstalled
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-destructive/15 text-destructive"
                }`}
              >
                {extInstalled ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Puzzle className="h-5 w-5" />
                )}
              </div>
              <div>
                <DialogTitle>
                  {extInstalled ? "从 DICT4.0 导入数据指引" : "未检测到数据同步浏览器插件"}
                </DialogTitle>
                <DialogDescription>
                  {extInstalled
                    ? `已连接同步助手 v${extVersion || "1.0.0"} · 上次导入：${relativeLabel}`
                    : "需先安装 Chrome / Edge 同步插件，即可一键同步原 DICT4.0 项目数据"}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {!extInstalled ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive dark:text-red-300">
                点击下方「安装插件」将自动下载插件压缩包（<code>dict-horizon-sync-extension.zip</code>），解压后即可完成安装。
              </div>

              <ol className="space-y-2.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <Badge variant="outline" className="mt-0.5 h-5 w-5 justify-center p-0">
                    1
                  </Badge>
                  <span>
                    点击下方 <strong className="text-foreground">「安装插件」</strong> 按钮下载压缩包并解压到本地文件夹。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Badge variant="outline" className="mt-0.5 h-5 w-5 justify-center p-0">
                    2
                  </Badge>
                  <span>
                    打开浏览器扩展页（<code>chrome://extensions</code> 或{" "}
                    <code>edge://extensions</code>），开启右上角 <strong className="text-foreground">「开发者模式」</strong>。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Badge variant="outline" className="mt-0.5 h-5 w-5 justify-center p-0">
                    3
                  </Badge>
                  <span>
                    点击 <strong className="text-foreground">「加载已解压的扩展程序」</strong> 选中解压目录，完成后点击重新检测即可。
                  </span>
                </li>
              </ol>

              <DialogFooter>
                <Button size="sm" variant="outline" onClick={() => detectExtension()}>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  重新检测
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleDownloadExtension}
                  disabled={downloading}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {downloading ? "正在下载插件包..." : "安装插件（下载插件包）"}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-4">
              {lastSummary && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                  最近同步记录：{lastSummary}
                </div>
              )}

              <ol className="space-y-2.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                  <Badge className="mt-0.5 h-5 w-5 shrink-0 justify-center p-0">1</Badge>
                  <div>
                    <div className="font-semibold text-foreground">
                      回到 DICT4.0（原平台）浏览项目列表
                    </div>
                    <p className="mt-0.5">
                      打开原 DICT4.0 项目列表并按需翻页，插件会自动被动捕获已加载的项目数据。
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                  <Badge className="mt-0.5 h-5 w-5 shrink-0 justify-center p-0">2</Badge>
                  <div>
                    <div className="font-semibold text-foreground">
                      点击浏览器右上角「同步助手」一键上传
                    </div>
                    <p className="mt-0.5">
                      核对已捕获的项目条数后点击「一键上传至远见视界」，自动关联集团并更新项目状态。
                    </p>
                  </div>
                </li>
                <li className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                  <Badge className="mt-0.5 h-5 w-5 shrink-0 justify-center p-0">3</Badge>
                  <div>
                    <div className="font-semibold text-foreground">
                      返回 DICT 远见视界查看最新数据
                    </div>
                    <p className="mt-0.5">
                      上传完成后回到本系统刷新页面，客户综合评分、在途商机高亮与项目份额将同步更新。
                    </p>
                  </div>
                </li>
              </ol>

              <DialogFooter>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void fetchSyncStatus();
                    window.location.reload();
                  }}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  刷新当前数据
                </Button>
                <Button
                  size="sm"
                  onClick={() => window.open(DICT4_URL, "_blank", "noopener,noreferrer")}
                >
                  前往 DICT4.0（原平台）
                  <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
