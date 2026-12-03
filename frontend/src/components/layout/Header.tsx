"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { LogoMark } from "@/components/brand/Logo";
import { useAuth } from "@/lib/auth/AuthContext";
import { RealtimeDot } from "./RealtimeIndicator";
import { ThemeCycleButton } from "./ThemeToggle";

/** Phone/tablet top bar: brand, live status, appearance, notifications, profile. */
export function Header({ notificationsHref, profileHref }: { notificationsHref: string; profileHref: string }) {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <header className="glass sticky top-0 z-30 border-b border-neutral-200/60 pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <LogoMark className="h-8 w-8" />
          <span className="font-display text-[20px] font-semibold text-neutral-900">GCA</span>
          <RealtimeDot />
        </div>
        <div className="flex items-center gap-0.5">
          <ThemeCycleButton />
          <Link
            href={notificationsHref}
            aria-label="Notifications"
            className="pressable flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <Bell className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </Link>
          <Link href={profileHref} aria-label="Profile and settings" className="pressable ml-1 flex h-10 w-10 items-center justify-center">
            <Avatar name={user.name} size="sm" />
          </Link>
        </div>
      </div>
    </header>
  );
}
