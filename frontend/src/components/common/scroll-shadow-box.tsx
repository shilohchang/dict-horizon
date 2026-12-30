"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

interface ScrollShadowBoxProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  hasMore?: boolean;
  onReachBottom?: () => void;
}

/**
 * 带顶部/底部动态滚动阴影的垂直滚动容器：
 * - 非触顶时自动显示顶部渐变阴影
 * - 非触底（或仍有更多数据可加载）时自动显示底部渐变阴影
 */
export function ScrollShadowBox({
  children,
  className,
  contentClassName,
  hasMore = false,
  onReachBottom,
}: ScrollShadowBoxProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [showTopShadow, setShowTopShadow] = useState(false);
  const [showBottomShadow, setShowBottomShadow] = useState(false);

  const updateShadows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    setShowTopShadow(scrollTop > 4);
    const notAtBottom = scrollTop + clientHeight < scrollHeight - 4;
    setShowBottomShadow(notAtBottom || hasMore);

    if (
      onReachBottom &&
      hasMore &&
      scrollTop + clientHeight >= scrollHeight - 80
    ) {
      onReachBottom();
    }
  }, [hasMore, onReachBottom]);

  useEffect(() => {
    updateShadows();
    const el = scrollRef.current;
    if (!el) return;

    const ro = new ResizeObserver(() => updateShadows());
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateShadows, children]);

  return (
    <div className={cn("relative overflow-hidden rounded-xl", className)}>
      {/* 顶部非触顶渐变阴影 */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-slate-900/18 via-slate-900/6 to-transparent transition-opacity duration-200 dark:from-black/75 dark:via-slate-950/45 dark:to-transparent",
          showTopShadow ? "opacity-100" : "opacity-0"
        )}
      />

      {/* 实际滚动内容区 */}
      <div
        ref={scrollRef}
        onScroll={updateShadows}
        className={cn(
          "app-scroll overflow-y-auto pr-1",
          contentClassName
        )}
      >
        {children}
      </div>

      {/* 底部非触底渐变阴影 */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-12 bg-gradient-to-t from-slate-900/20 via-slate-900/8 to-transparent transition-opacity duration-200 dark:from-black/80 dark:via-slate-950/50 dark:to-transparent",
          showBottomShadow ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  );
}
