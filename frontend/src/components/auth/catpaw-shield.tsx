"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api, setStoredPawToken } from "@/lib/api";

interface CatPawShieldProps {
  onVerified: (verified: boolean) => void;
}

export function CatPawShield({ onVerified }: CatPawShieldProps) {
  const [state, setState] = useState<"checking" | "running" | "verified" | "error">("checking");
  const [progress, setProgress] = useState(5);
  const [errorMsg, setErrorMsg] = useState("");
  const workersRef = useRef<Worker[]>([]);

  const cleanupWorkers = useCallback(() => {
    for (const w of workersRef.current) {
      try {
        w.terminate();
      } catch {
        // ignore
      }
    }
    workersRef.current = [];
  }, []);

  const runChallenge = useCallback(async () => {
    cleanupWorkers();
    setErrorMsg("");
    setState("checking");
    setProgress(8);

    try {
      const cfgRes = await api.pawConfig();
      if (!cfgRes.data.enabled || cfgRes.data.verified) {
        setProgress(100);
        setState("verified");
        onVerified(true);
        return;
      }

      onVerified(false);
      setState("running");
      setProgress(15);

      const chRes = await api.pawChallenge("dict-horizon:login");
      const task = chRes.data;
      setProgress(22);

      const workerCount = Math.min(
        3,
        Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) - 1))
      );
      const maxIters = 50_000_000;
      let hashesAccum = 0;
      let settled = false;
      let failedWorkers = 0;

      const statsTimer = window.setInterval(() => {
        const expected = Math.pow(2, task.bits);
        const estPct = Math.min(94, Math.max(25, Math.round((hashesAccum / (expected * 1.4)) * 90)));
        setProgress(estPct);
      }, 200);

      const solvedNonce = await new Promise<string>((resolve, reject) => {
        const stamp = Date.now();
        for (let i = 0; i < workerCount; i++) {
          const worker = new Worker(`/__cowcatwaf/assets/catpaw.worker.min.js?v=${stamp}`);
          workersRef.current.push(worker);

          worker.onmessage = (evt) => {
            if (settled) return;
            const d = evt.data || {};
            if (d.type === "progress" && typeof d.hashes === "number") {
              hashesAccum += d.hashes;
              return;
            }
            if (d.error) {
              failedWorkers += 1;
              if (failedWorkers >= workerCount) {
                settled = true;
                reject(new Error(String(d.error)));
              }
              return;
            }
            if (typeof d.nonce === "string") {
              settled = true;
              resolve(d.nonce);
            }
          };

          worker.onerror = (errEvt) => {
            if (settled) return;
            failedWorkers += 1;
            if (failedWorkers >= workerCount) {
              settled = true;
              reject(new Error(errEvt.message || "验证服务初始化失败"));
            }
          };

          worker.postMessage({
            prefix: task.prefix,
            bits: task.bits,
            start: i,
            step: workerCount,
            max_iters: maxIters,
            worker_type: task.worker_type || "wasm",
          });
        }
      }).finally(() => {
        window.clearInterval(statsTimer);
        cleanupWorkers();
      });

      setProgress(96);

      const verRes = await api.pawVerify(task.task_id, solvedNonce);
      setStoredPawToken(verRes.data.paw_token);
      setProgress(100);
      setState("verified");
      onVerified(true);
    } catch (e) {
      cleanupWorkers();
      setState("error");
      setErrorMsg(e instanceof Error ? e.message : "人机验证失败，请重试");
      onVerified(false);
    }
  }, [cleanupWorkers, onVerified]);

  useEffect(() => {
    void runChallenge();
    return () => cleanupWorkers();
  }, [runChallenge, cleanupWorkers]);

  if (state === "verified") {
    return null;
  }

  return (
    <div className="space-y-2.5 px-1 py-1 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-white">
          {state === "error" ? (
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          )}
          {state === "error" ? "人机验证失败" : "人机验证"}
        </span>
        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          {progress}%
        </span>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-white/60 dark:bg-slate-800/80">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            state === "error" ? "bg-rose-500" : "bg-blue-600"
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {state === "error" && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="truncate text-[11px] text-rose-600 dark:text-rose-400">
            {errorMsg}
          </span>
          <Button size="xs" variant="outline" onClick={() => void runChallenge()}>
            <RefreshCw className="mr-1 h-3 w-3" />
            重试
          </Button>
        </div>
      )}
    </div>
  );
}
