"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  theme: ResolvedTheme;
  source: "system" | "time" | "manual";
  toggleTheme: () => void;
  resetAutoTheme: () => void;
}

const STORAGE_KEY = "dict_horizon_theme_manual";

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveAutoTheme(): { theme: ResolvedTheme; source: "system" | "time" } {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
    const lightMq = window.matchMedia("(prefers-color-scheme: light)");
    // 若系统/浏览器支持 prefers-color-scheme，则 dark 或 light 必有一个为 true
    if (darkMq.matches || lightMq.matches) {
      return {
        theme: darkMq.matches ? "dark" : "light",
        source: "system",
      };
    }
  }
  // 系统不支持时，早 6:00 至晚 20:00（不含 20:00）为白天模式，其余为夜间模式
  const hour = new Date().getHours();
  return {
    theme: hour >= 6 && hour < 20 ? "light" : "dark",
    source: "time",
  };
}

function applyThemeClass(theme: ResolvedTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ResolvedTheme>("light");
  const [source, setSource] = useState<"system" | "time" | "manual">("system");

  const syncTheme = useCallback(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      setTheme(saved);
      setSource("manual");
      applyThemeClass(saved);
      return;
    }
    const auto = resolveAutoTheme();
    setTheme(auto.theme);
    setSource(auto.source);
    applyThemeClass(auto.theme);
  }, []);

  useEffect(() => {
    syncTheme();

    const darkMq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    const handleSystemChange = () => {
      if (!window.localStorage.getItem(STORAGE_KEY)) {
        syncTheme();
      }
    };

    darkMq?.addEventListener?.("change", handleSystemChange);

    // 兜底时间模式：每分钟检查一次 06:00 / 20:00 切换边界
    const timer = window.setInterval(() => {
      if (!window.localStorage.getItem(STORAGE_KEY)) {
        syncTheme();
      }
    }, 60_000);

    return () => {
      darkMq?.removeEventListener?.("change", handleSystemChange);
      window.clearInterval(timer);
    };
  }, [syncTheme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ResolvedTheme = prev === "dark" ? "light" : "dark";
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
      setSource("manual");
      applyThemeClass(next);
      return next;
    });
  }, []);

  const resetAutoTheme = useCallback(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    syncTheme();
  }, [syncTheme]);

  return (
    <ThemeContext.Provider value={{ theme, source, toggleTheme, resetAutoTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
