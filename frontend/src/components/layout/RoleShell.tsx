"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { NAV_ITEMS } from "@/lib/navigation";
import { Sidebar } from "./Sidebar";
import { BottomNav } from "./BottomNav";
import { Header } from "./Header";
import { Spinner } from "../ui/Spinner";
import { RealtimeIndicator } from "./RealtimeIndicator";
import { getSocket } from "@/lib/realtime/socket";
import type { UserRole } from "@/types/api";

/**
 * Enforces role-based routing on the client for navigation/UX purposes only.
 * The backend remains the sole authority on authorization (docs/13 §3, §91) —
 * this redirect is a UX convenience, never a security boundary.
 */
/**
 * Each role gets a related but distinct workspace: elders and trusted contacts
 * use the calm light theme; caregivers and admins work in a dark operational
 * console. Set on <html> so portalled dialogs share the theme.
 */
const ROLE_THEME: Record<UserRole, "light" | "dark"> = { ELDER: "light", TRUSTED_CONTACT: "light", CAREGIVER: "dark", ADMIN: "dark" };

export function RoleShell({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = ROLE_THEME[role];
    return () => {
      delete root.dataset.theme;
    };
  }, [role]);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (user.role !== role) {
      router.replace(ROLE_HOME[user.role]);
      return;
    }
    getSocket(); // open the shared realtime connection once signed in
  }, [isLoading, user, role, router]);

  if (isLoading || !user || user.role !== role) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }

  const items = NAV_ITEMS[role];
  const rootPath = items[0]?.href ?? "/";
  const notificationsHref = `${rootPath}/notifications`;
  const profileHref = `${rootPath}/profile`;

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <Sidebar items={items} profileHref={profileHref} />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <Header notificationsHref={notificationsHref} profileHref={profileHref} />
        <div className="border-b border-neutral-200 bg-surface px-4 py-1.5 lg:hidden">
          <RealtimeIndicator />
        </div>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-5 pb-28 sm:px-8 sm:py-8 lg:pb-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
        <BottomNav items={items} />
      </div>
    </div>
  );
}
