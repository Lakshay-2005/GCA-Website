"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Bell, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/AuthContext";
import { Logo } from "@/components/brand/Logo";
import { Avatar } from "../ui/Avatar";
import { RealtimeIndicator } from "./RealtimeIndicator";
import { ThemeToggle } from "./ThemeToggle";
import { isNavActive, type NavItem } from "@/lib/navigation";

export const ROLE_LABEL: Record<string, string> = {
  ELDER: "Elder",
  CAREGIVER: "Caregiver",
  TRUSTED_CONTACT: "Trusted contact",
  ADMIN: "Administrator",
};

/** Desktop sidebar (≥1024px). The active item's background slides between items. */
export function Sidebar({ items, profileHref, notificationsHref }: { items: NavItem[]; profileHref: string; notificationsHref: string }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  if (!user) return null;
  const elderly = user.role === "ELDER" || user.role === "TRUSTED_CONTACT";
  const showBell = !items.some((i) => i.href === notificationsHref);

  return (
    <aside className="sticky top-0 hidden h-screen w-[272px] shrink-0 flex-col border-r border-neutral-200/80 bg-surface-2 lg:flex">
      <div className="flex items-center justify-between px-6 pb-2 pt-7">
        <Logo tone="light" />
        {showBell && (
          <Link
            href={notificationsHref}
            aria-label="Notifications"
            className="pressable flex h-10 w-10 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <Bell className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </Link>
        )}
      </div>

      <nav className="mt-6 flex flex-1 flex-col gap-1 px-4" aria-label="Primary">
        {items.map((item) => {
          const isActive = isNavActive(pathname, item.href, item.href === items[0]?.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "group relative flex items-center gap-3 rounded-pill px-4 font-bold transition-colors",
                elderly ? "min-h-[56px] text-[18px]" : "min-h-[44px] text-[15px]",
                isActive ? "text-primary-hover" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active"
                  className="absolute inset-0 rounded-pill bg-primary-light"
                  transition={{ type: "spring", stiffness: 520, damping: 40 }}
                />
              )}
              <Icon className={cn("relative shrink-0", elderly ? "h-6 w-6" : "h-[19px] w-[19px]")} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
              <span className="relative">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-col gap-3 px-4 pb-4">
        <div className="px-2">
          <RealtimeIndicator />
        </div>
        <ThemeToggle layoutId="theme-thumb-sidebar" />
        <div className="flex items-center gap-2 rounded-[22px] border border-neutral-200/80 bg-surface p-2">
          <Link href={profileHref} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 transition-colors hover:bg-neutral-100">
            <Avatar name={user.name} size="sm" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[14px] font-semibold text-neutral-900">{user.name}</span>
              <span className="block truncate text-[12px] text-neutral-500">{ROLE_LABEL[user.role] ?? user.role}</span>
            </span>
          </Link>
          <button
            onClick={() => void logout()}
            aria-label="Log out"
            title="Log out"
            className="pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
