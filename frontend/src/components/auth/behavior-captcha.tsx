"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, GripHorizontal, Loader2, RefreshCw } from "lucide-react";

import { api, BehaviorChallengeData, BehaviorProofPayload } from "@/lib/api";

interface BehaviorCaptchaProps {
  disabled?: boolean;
  sending?: boolean;
  cooldown?: number;
  resetSignal?: number;
  onComplete: (challengeId: string, proof: BehaviorProofPayload) => void;
}

function detectTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints ?? 0) > 0
  );
}

export function BehaviorCaptcha({
  disabled = false,
  sending = false,
  cooldown = 0,
  resetSignal = 0,
  onComplete,
}: BehaviorCaptchaProps) {
  const [challenge, setChallenge] = useState<BehaviorChallengeData | null>(null);
  const [loading, setLoading] = useState(false);
  const [pressedCodes, setPressedCodes] = useState<Set<string>>(new Set());
  const [progressPct, setProgressPct] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [mobileUnlocked, setMobileUnlocked] = useState(false);
  const [statusTip, setStatusTip] = useState("");
  const [verified, setVerified] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const keyDownTimesRef = useRef<Record<string, number>>({});
  const untrustedRef = useRef(0);
  const dragStartTsRef = useRef(0);
  const holdStartTsRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const keysHeldAllWayRef = useRef(true);
  const pointsRef = useRef<{ t: number; x: number; y: number }[]>([]);
  const pressedRef = useRef<Set<string>>(new Set());

  const loadChallenge = useCallback(async () => {
    setLoading(true);
    setProgressPct(0);
    setDragging(false);
    setMobileUnlocked(false);
    setVerified(false);
    setStatusTip("");
    keyDownTimesRef.current = {};
    untrustedRef.current = 0;
    pointsRef.current = [];
    try {
      const mode = detectTouchDevice() ? "mobile" : "desktop";
      const res = await api.getBehaviorChallenge(mode);
      setChallenge(res.data);
    } catch {
      setStatusTip("加载失败，请点击刷新");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChallenge();
  }, [loadChallenge, resetSignal]);

  // 桌面端监听物理键位（event.code，兼容大小写与中文输入法）
  useEffect(() => {
    if (!challenge || challenge.mode !== "desktop") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted) untrustedRef.current += 1;
      if (!challenge.key_codes.includes(e.code)) return;
      if (!keyDownTimesRef.current[e.code]) {
        keyDownTimesRef.current[e.code] = performance.now();
      }
      const next = new Set(pressedRef.current);
      next.add(e.code);
      pressedRef.current = next;
      setPressedCodes(next);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!challenge.key_codes.includes(e.code)) return;
      const next = new Set(pressedRef.current);
      next.delete(e.code);
      pressedRef.current = next;
      setPressedCodes(next);
      if (dragging) {
        keysHeldAllWayRef.current = false;
      }
    };

    const onBlur = () => {
      pressedRef.current = new Set();
      setPressedCodes(new Set());
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [challenge, dragging]);

  const allKeysHeld =
    challenge?.mode === "desktop" &&
    challenge.key_codes.length > 0 &&
    challenge.key_codes.every((c) => pressedCodes.has(c));

  function clearHoldTimer() {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (disabled || sending || cooldown > 0 || !challenge || verified) return;
    if (!e.isTrusted) untrustedRef.current += 1;

    setStatusTip("");
    if (challenge.mode === "desktop") {
      if (!allKeysHeld) {
        setStatusTip(`请先同时按住 ${challenge.key_labels.join(" + ")}`);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
      keysHeldAllWayRef.current = true;
      dragStartTsRef.current = performance.now();
      pointsRef.current = [{ t: 0, x: Math.round(e.clientX), y: Math.round(e.clientY) }];
      return;
    }

    // 移动端：长按 >= 180ms 解锁拖动
    e.currentTarget.setPointerCapture(e.pointerId);
    holdStartTsRef.current = performance.now();
    setMobileUnlocked(false);
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      setMobileUnlocked(true);
      setDragging(true);
      dragStartTsRef.current = performance.now();
      pointsRef.current = [{ t: 0, x: Math.round(e.clientX), y: Math.round(e.clientY) }];
    }, Math.max(180, challenge.hold_ms_min));
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !challenge || !trackRef.current) return;
    if (!e.isTrusted) untrustedRef.current += 1;

    if (challenge.mode === "desktop" && !allKeysHeld) {
      keysHeldAllWayRef.current = false;
    }

    const rect = trackRef.current.getBoundingClientRect();
    const usableWidth = Math.max(1, rect.width - 40);
    const relX = Math.max(0, Math.min(usableWidth, e.clientX - rect.left - 20));
    const pct = (relX / usableWidth) * 100;
    setProgressPct(pct);

    const t = Math.round(performance.now() - dragStartTsRef.current);
    const pts = pointsRef.current;
    if (pts.length < 150) {
      pts.push({ t, x: Math.round(e.clientX), y: Math.round(e.clientY) });
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    clearHoldTimer();
    if (!challenge) return;
    if (!dragging) {
      if (challenge.mode === "mobile" && holdStartTsRef.current > 0) {
        setStatusTip("请长按滑块后再拖动");
      }
      holdStartTsRef.current = 0;
      setMobileUnlocked(false);
      return;
    }
    if (!e.isTrusted) untrustedRef.current += 1;

    setDragging(false);
    const now = performance.now();
    const durationMs = Math.round(now - dragStartTsRef.current);
    const finalPct = Number(progressPct.toFixed(1));
    const tol = challenge.tolerance_pct || 7;

    if (Math.abs(finalPct - challenge.target_pct) > tol) {
      setProgressPct(0);
      setMobileUnlocked(false);
      setStatusTip("请拖至目标区域内松开");
      return;
    }

    if (challenge.mode === "desktop" && !keysHeldAllWayRef.current) {
      setProgressPct(0);
      setStatusTip("拖动期间请保持按键不松开");
      return;
    }

    const kTimes = challenge.key_codes
      .map((c) => keyDownTimesRef.current[c] || 0)
      .filter((v) => v > 0);
    const keyDeltaMs =
      kTimes.length >= 2 ? Math.round(Math.abs(kTimes[1] - kTimes[0])) : 0;
    const latestKeyTs = kTimes.length ? Math.max(...kTimes) : dragStartTsRef.current;
    const keyToDragMs = Math.max(0, Math.round(dragStartTsRef.current - latestKeyTs));
    const holdMs =
      challenge.mode === "mobile" && holdStartTsRef.current > 0
        ? Math.round(dragStartTsRef.current - holdStartTsRef.current)
        : 0;

    setVerified(true);
    onComplete(challenge.challenge_id, {
      mode: challenge.mode,
      pressed_codes: Array.from(pressedRef.current),
      keys_held_during_drag: keysHeldAllWayRef.current,
      key_delta_ms: keyDeltaMs,
      key_to_drag_ms: keyToDragMs,
      hold_ms: holdMs,
      final_pct: finalPct,
      duration_ms: durationMs,
      untrusted_events: untrustedRef.current,
      points: pointsRef.current,
    });
  }

  if (cooldown > 0) {
    return (
      <div className="flex h-10 items-center justify-between rounded-lg border border-white/40 bg-white/45 px-3 text-xs text-slate-700 dark:border-white/15 dark:bg-slate-950/40 dark:text-slate-300">
        <span>验证码已发送</span>
        <span className="font-mono">{cooldown}s 后可重发</span>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-white/45 bg-white/40 p-2.5 dark:border-white/15 dark:bg-slate-950/35">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5 text-slate-800 dark:text-slate-200">
          {loading || !challenge ? (
            <span className="text-slate-500">加载安全验证...</span>
          ) : challenge.mode === "desktop" ? (
            <>
              <span>按住</span>
              {challenge.key_codes.map((code, idx) => {
                const active = pressedCodes.has(code);
                return (
                  <kbd
                    key={code}
                    className={`inline-flex h-5 min-w-5 items-center justify-center rounded border px-1.5 font-mono text-[11px] font-semibold transition-colors ${
                      active
                        ? "border-emerald-500 bg-emerald-500 text-white shadow-sm"
                        : "border-slate-400/70 bg-white/80 text-slate-900 dark:border-white/25 dark:bg-slate-800 dark:text-white"
                    }`}
                  >
                    {challenge.key_labels[idx]}
                  </kbd>
                );
              })}
              <span>拖动滑块至目标区发送短信</span>
            </>
          ) : (
            <span>长按滑块后拖至目标区发送短信</span>
          )}
        </div>
        <button
          type="button"
          disabled={loading || sending}
          onClick={() => void loadChallenge()}
          title="换一组"
          className="rounded p-1 text-slate-600 transition-colors hover:bg-white/50 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* 拖动轨道 */}
      <div
        ref={trackRef}
        className="relative h-10 w-full select-none overflow-hidden rounded-lg border border-white/50 bg-slate-900/10 touch-none dark:border-white/15 dark:bg-slate-950/60"
      >
        {/* 目标区域高亮 */}
        {challenge && (
          <div
            className="pointer-events-none absolute top-1 bottom-1 rounded-md border border-dashed border-emerald-500/80 bg-emerald-500/20"
            style={{
              left: `calc(${challenge.target_pct}% - 24px)`,
              width: "48px",
            }}
          />
        )}

        {/* 已拖动进度条 */}
        <div
          className={`pointer-events-none absolute inset-y-0 left-0 transition-colors ${
            verified ? "bg-emerald-500/35" : "bg-blue-500/25"
          }`}
          style={{ width: `calc(${progressPct}% + 20px)` }}
        />

        {/* 可拖动滑块 */}
        <div
          role="slider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progressPct)}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute top-1 bottom-1 flex w-10 cursor-grab items-center justify-center rounded-md shadow-sm transition-colors active:cursor-grabbing ${
            verified || sending
              ? "bg-emerald-600 text-white"
              : allKeysHeld || mobileUnlocked
                ? "bg-emerald-500 text-white"
                : "bg-white/90 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
          }`}
          style={{
            left: `calc(${progressPct}% - ${(progressPct / 100) * 40}px)`,
          }}
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : verified ? (
            <Check className="h-4 w-4" />
          ) : (
            <GripHorizontal className="h-4 w-4" />
          )}
        </div>
      </div>

      {statusTip && (
        <div className="text-[11px] text-amber-700 dark:text-amber-300">
          {statusTip}
        </div>
      )}
    </div>
  );
}
