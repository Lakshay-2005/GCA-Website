"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { Logo } from "@/components/brand/Logo";
import { useAuth } from "@/lib/auth/AuthContext";

export function Header({ notificationsHref, profileHref }: { notificationsHref: string; profileHref: string }) {
  const { user } = useAuth();
  if (!user) return null;

  return (
    <header className="sticky top-0 z-30 flex min-h-touch items-center justify-between border-b border-neutral-200 bg-surface/95 px-4 py-2.5 backdrop-blur sm:hidden">
      <Logo tone="light" showWordmark={false} markClassName="h-8 w-8" />
      <div className="flex items-center gap-1.5">
        <Link
          href={notificationsHref}
          aria-label="Notifications"
          className="flex min-h-touch min-w-touch items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
        >
          <Bell className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </Link>
        <Link href={profileHref} aria-label="Profile" className="flex min-h-touch min-w-touch items-center justify-center">
          <Avatar name={user.name} size="sm" />
        </Link>
      </div>
    </header>
  );
}
