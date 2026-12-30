"use client";

const DEVICE_FP_KEY = "dict_horizon_device_fp";

/** 生成并持久化本机设备指纹（用于关联封禁设备跨账号扣分） */
export function getDeviceFingerprint(): string {
  if (typeof window === "undefined") return "";
  const cached = window.localStorage.getItem(DEVICE_FP_KEY);
  if (cached) return cached;

  const traits = [
    navigator.userAgent || "",
    navigator.language || "",
    `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    String(navigator.hardwareConcurrency || 0),
    Intl.DateTimeFormat().resolvedOptions().timeZone || "",
  ].join("|");

  let hash = 2166136261;
  for (let i = 0; i < traits.length; i++) {
    hash ^= traits.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = Math.random().toString(36).slice(2, 8);
  const fp = `fp_${(hash >>> 0).toString(16)}_${suffix}`;
  window.localStorage.setItem(DEVICE_FP_KEY, fp);
  return fp;
}

/** 采集登录时的设备与自动化特征上下文 */
export function collectLoginRiskContext(): Record<string, unknown> {
  if (typeof window === "undefined") return {};
  const nav = navigator as Navigator & { webdriver?: boolean };
  const ua = (navigator.userAgent || "").toLowerCase();
  return {
    device_fp: getDeviceFingerprint(),
    webdriver: Boolean(nav.webdriver),
    headless: ua.includes("headless"),
  };
}

/**
 * 实时鼠标点击器监测探针：
 * 若在短时间内出现 >= 8 次超高频点击（间隔 < 85ms）且期间几乎无鼠标移动轨迹，
 * 判定为鼠标连点器/脚本操作并回调上报。
 */
export function startAutoClickerMonitor(
  onDetected: (detail: { clicks: number; avgIntervalMs: number }) => void
): () => void {
  if (typeof window === "undefined") return () => {};

  const clickTimes: number[] = [];
  let pointerMovesSinceReset = 0;
  let reported = false;

  const onMove = () => {
    pointerMovesSinceReset += 1;
  };

  const onClick = () => {
    if (reported) return;
    const now = performance.now();
    clickTimes.push(now);
    while (clickTimes.length > 10) clickTimes.shift();

    if (clickTimes.length >= 8) {
      const span = clickTimes[clickTimes.length - 1] - clickTimes[0];
      const avg = span / (clickTimes.length - 1);
      if (avg < 85 && pointerMovesSinceReset <= 1) {
        reported = true;
        onDetected({ clicks: clickTimes.length, avgIntervalMs: Math.round(avg) });
      }
      if (span > 2000) {
        pointerMovesSinceReset = 0;
      }
    }
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("click", onClick, { passive: true });
  return () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("click", onClick);
  };
}
