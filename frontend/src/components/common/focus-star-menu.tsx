"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Star, X } from "lucide-react";

import { api } from "@/lib/api";

interface FocusStarMenuProps {
  entityType: "customer" | "opportunity" | "project";
  entityId: number;
  isFocused?: boolean;
  focusRemainingDays?: number;
  maxFocusDays?: number;
  onUpdated?: () => void;
}

export function FocusStarMenu({
  entityType,
  entityId,
  isFocused = false,
  focusRemainingDays = 0,
  maxFocusDays = 8,
  onUpdated,
}: FocusStarMenuProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const maxDays = maxFocusDays >= 12 ? 12 : 8;
  const dayOptions = Array.from({ length: maxDays - 1 }, (_, i) => i + 2);

  function clearCloseTimer() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function openMenu() {
    clearCloseTimer();
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const menuWidth = 236;
      const estimatedHeight = maxDays === 12 ? 196 : 162;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight;
      const left = Math.max(
        12,
        Math.min(rect.left - 8, window.innerWidth - menuWidth - 12)
      );
      const top = openUp ? rect.top - 6 : rect.bottom + 6;
      setPos({ top, left, openUp });
    }
    setOpen(true);
  }

  function scheduleClose() {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 140);
  }

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  async function handleSelectDays(days: number) {
    if (saving) return;
    setSaving(true);
    try {
      await api.setFocus(entityType, entityId, days);
      setOpen(false);
      onUpdated?.();
    } catch {
      // ignore transient error
    } finally {
      setSaving(false);
    }
  }

  const menuPortal =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              transform: pos.openUp ? "translateY(-100%)" : undefined,
            }}
            className="z-50 w-[236px] rounded-xl border border-border bg-popover p-2.5 text-popover-foreground shadow-xl ui-scale-in"
          >
            <div className="mb-2 flex items-center justify-between gap-1.5">
              <span className="flex items-center gap-1 text-xs font-semibold">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                重点跟进置顶
              </span>
              {maxDays === 12 ? (
                <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                  A级可延至12天
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">2~8天</span>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {dayOptions.map((d) => {
                const isExtended = d > 8;
                const isCurrent = isFocused && focusRemainingDays === d;
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={saving}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSelectDays(d);
                    }}
                    className={`rounded-md border px-1.5 py-1 text-xs font-medium transition ${
                      isCurrent
                        ? "border-amber-500 bg-amber-500 text-white"
                        : isExtended
                          ? "border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500 hover:text-white dark:text-amber-300"
                          : "border-border bg-muted/40 text-foreground hover:border-amber-500 hover:bg-amber-500 hover:text-white"
                    }`}
                  >
                    {d}天
                  </button>
                );
              })}
            </div>

            {isFocused && (
              <button
                type="button"
                disabled={saving}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSelectDays(0);
                }}
                className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-border py-1 text-[11px] text-muted-foreground transition hover:border-rose-400/60 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <X className="h-3 w-3" />
                取消重点跟进
              </button>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 align-middle"
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={isFocused ? `重点跟进中（剩余${focusRemainingDays}天）` : "设为重点跟进"}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        className={`inline-flex items-center gap-0.5 rounded-full p-0.5 transition ${
          isFocused
            ? "text-amber-400 hover:scale-110"
            : "text-muted-foreground/50 hover:text-amber-400"
        }`}
      >
        <Star
          className={`h-3.5 w-3.5 transition ${
            isFocused
              ? "fill-amber-400 text-amber-400 drop-shadow-[0_0_4px_rgba(251,191,36,0.75)]"
              : ""
          }`}
        />
        {isFocused && focusRemainingDays > 0 && (
          <span className="rounded bg-amber-500/15 px-1 text-[10px] font-semibold leading-4 text-amber-600 dark:text-amber-300">
            {focusRemainingDays}天
          </span>
        )}
      </button>
      {menuPortal}
    </span>
  );
}
