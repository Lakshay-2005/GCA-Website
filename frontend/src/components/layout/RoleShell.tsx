"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { NAV_ITEMS } from "@/lib/navigation";
import { Sidebar } from "./Sidebar";
import { BottomNav } from "./BottomNav";
import { Header } from "./Header";
import { CommandPalette } from "./CommandPalette";
import { LogoMark } from "../brand/Logo";
import { getSocket } from "@/lib/realtime/socket";
import type { UserRole } from "@/types/api";

/**
 * Enforces role-based routing on the client for navigation/UX purposes only.
 * The backend remains the sole authority on authorization (docs/13 §3, §91) —
 * this redirect is a UX convenience, never a security boundary.
 *
 * Layout: phones and tablets get an app shell (top bar + floating tab bar);
 * laptops get a sidebar workspace. Theme follows the viewer's choice for every
 * role; data-role selects the elder-friendly typeface.
 */
export function RoleShell({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.role = role;
    return () => {
      delete root.dataset.role;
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
      <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading">
        <motion.div animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }} transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}>
          <LogoMark className="h-12 w-12" />
        </motion.div>
      </div>
    );
  }

  const items = NAV_ITEMS[role];
  const rootPath = items[0]?.href ?? "/";
  const notificationsHref = `${rootPath}/notifications`;
  const profileHref = `${rootPath}/profile`;
  const elderly = role === "ELDER" || role === "TRUSTED_CONTACT";

  return (
    <div className="flex min-h-screen bg-neutral-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <Sidebar items={items} profileHref={profileHref} notificationsHref={notificationsHref} />
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <Header notificationsHref={notificationsHref} profileHref={profileHref} />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-36 pt-5 outline-none sm:px-6 lg:px-10 lg:pb-12 lg:pt-9">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto w-full max-w-[1320px]"
          >
            {children}
          </motion.div>
        </main>
        <BottomNav items={items} large={elderly} />
        {!elderly && <CommandPalette items={items} profileHref={profileHref} notificationsHref={notificationsHref} />}
      </div>
    </div>
  );
}
