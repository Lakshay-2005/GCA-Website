"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { tokenStore } from "./tokenStore";
import { AuthApi } from "../api/endpoints";
import { takeRefreshedUser, tryRefresh } from "../api/client";
import { disconnectSocket } from "../realtime/socket";
import type { PublicUser, UserRole } from "@/types/api";

interface AuthContextValue {
  user: PublicUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<PublicUser>;
  register: (input: { name: string; email: string; password: string; role: "ELDER" | "CAREGIVER" | "TRUSTED_CONTACT"; phone?: string }) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_HOME: Record<UserRole, string> = {
  ELDER: "/elder",
  CAREGIVER: "/caregiver",
  TRUSTED_CONTACT: "/contact",
  ADMIN: "/admin",
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  const refreshUser = useCallback(async () => {
    // The access token lives in memory only, so after a reload we restore the
    // session from the refresh token before asking who the user is.
    if (!tokenStore.getAccessToken() && !(tokenStore.getRefreshToken() && (await tryRefresh()))) {
      tokenStore.clear();
      setUser(null);
      setIsLoading(false);
      return;
    }
    const restored = takeRefreshedUser();
    if (restored) {
      setUser(restored);
      setIsLoading(false);
      return;
    }
    try {
      const { data } = await AuthApi.me();
      setUser(data);
    } catch {
      tokenStore.clear();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await AuthApi.login(email, password);
    tokenStore.setTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(
    async (input: { name: string; email: string; password: string; role: "ELDER" | "CAREGIVER" | "TRUSTED_CONTACT"; phone?: string }) => {
      const { data } = await AuthApi.register(input);
      tokenStore.setTokens(data.accessToken, data.refreshToken);
      setUser(data.user);
      return data.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const refreshToken = tokenStore.getRefreshToken();
    try {
      if (refreshToken) await AuthApi.logout(refreshToken);
    } catch {
      // Best-effort server-side revocation; always clear local state.
    }
    tokenStore.clear();
    disconnectSocket();
    setUser(null);
    router.push("/login");
    router.refresh();
  }, [router]);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
