"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import {
  api,
  AuthUser,
  getStoredToken,
  setLastUsername,
  setStoredToken,
} from "@/lib/api";
import { loginWithPasskeyBrowser } from "@/lib/webauthn";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  loginByMethod: (
    username: string,
    method: string,
    credential?: string,
    smsToken?: string
  ) => Promise<AuthUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      if (pathname !== "/login") {
        router.replace("/login");
      }
      return;
    }
    try {
      const res = await api.me();
      setUser(res.data);
      setLastUsername(res.data.username);
    } catch {
      // Token 失效：清理令牌并跳回登录页（带上 expired=1 触发自动填充上次用户名）
      setStoredToken(null);
      setUser(null);
      if (pathname !== "/login") {
        router.replace("/login?expired=1");
      }
    } finally {
      setLoading(false);
    }
  }, [pathname, router]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password);
    setStoredToken(res.data.access_token);
    setLastUsername(res.data.user.username);
    setUser(res.data.user);
    return res.data.user;
  }, []);

  const loginByMethod = useCallback(
    async (
      username: string,
      method: string,
      credential = "",
      smsToken = ""
    ) => {
      if (method === "passkey") {
        const res = await loginWithPasskeyBrowser(username);
        setStoredToken(res.access_token);
        setLastUsername(res.user.username);
        setUser(res.user);
        return res.user;
      }
      const res = await api.loginByMethod(
        username,
        method,
        credential,
        smsToken
      );
      setStoredToken(res.data.access_token);
      setLastUsername(res.data.user.username);
      setUser(res.data.user);
      return res.data.user;
    },
    []
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, loginByMethod, logout, refreshMe }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
