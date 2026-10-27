"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/AuthContext";
import { Logo } from "@/components/brand/Logo";
import { Avatar } from "../ui/Avatar";
import { RealtimeIndicator } from "./RealtimeIndicator";
import { isNavActive, type NavItem } from "@/lib/navigation";

const ROLE_LABEL: Record<string, string> = {
  ELDER: "Elder",
  CAREGIVER: "Caregiver",
  TRUSTED_CONTACT: "Trusted Contact",
  ADMIN: "Administrator",
};

/** Desktop/tablet sidebar navigation (docs/13 §47, docs/11 §18). */
export function Sidebar({ items, profileHref }: { items: NavItem[]; profileHref: string }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();

  if (!user) return null;
  // Caregiver/admin consoles use dark chrome; elder and trusted-contact keep a calm light sidebar.
  const light = user.role === "ELDER" || user.role === "TRUSTED_CONTACT";

  return (
    <aside className={cn("sticky top-0 hidden h-screen w-64 shrink-0 flex-col lg:flex", light ? "border-r border-neutral-200 bg-surface" : "bg-ink")}>
      <div className="px-5 pb-2 pt-6">
        <Logo tone={light ? "light" : "dark"} />
      </div>

      <nav className="mt-4 flex flex-1 flex-col gap-0.5 px-3" aria-label="Primary">
        {items.map((item) => {
          const isActive = isNavActive(pathname, item.href, item.href === items[0]?.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "group relative flex min-h-touch items-center gap-3 rounded-md px-3 text-secondary font-medium transition-colors",
                light
                  ? isActive
                    ? "bg-primary-light text-primary"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                  : isActive
                    ? "bg-white/10 text-white"
                    : "text-white/65 hover:bg-white/5 hover:text-white",
                light && "text-body",
              )}
            >
              {isActive && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" aria-hidden="true" />}
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-5 pb-3">
        <RealtimeIndicator tone={light ? "surface" : "ink"} />
      </div>
      <div className={cn("border-t p-3", light ? "border-neutral-200" : "border-white/10")}>
        <Link href={profileHref} className={cn("flex min-h-touch items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors", light ? "hover:bg-neutral-100" : "hover:bg-white/5")}>
          <Avatar name={user.name} size="sm" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className={cn("truncate text-secondary font-semibold", light ? "text-neutral-900" : "text-white")}>{user.name}</p>
            <p className={cn("truncate text-caption", light ? "text-neutral-600" : "text-white/60")}>{ROLE_LABEL[user.role] ?? user.role}</p>
          </div>
          <UserRound className={cn("h-4 w-4 shrink-0", light ? "text-neutral-400" : "text-white/40")} strokeWidth={2} aria-hidden="true" />
        </Link>
        <button
          onClick={() => void logout()}
          className={cn(
            "mt-1 flex min-h-touch w-full items-center gap-2.5 rounded-md px-2 text-secondary font-medium transition-colors",
            light ? "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900" : "text-white/65 hover:bg-white/5 hover:text-white",
          )}
        >
          <LogOut className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Log out
        </button>
      </div>
    </aside>
  );
}
