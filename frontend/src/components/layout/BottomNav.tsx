"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isNavActive, type NavItem } from "@/lib/navigation";

/** Bottom navigation for mobile (docs/13 §47, docs/12 §21). Hidden on tablet/desktop where Sidebar takes over. */
export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
        {items.map((item) => {
          const isActive = isNavActive(pathname, item.href, item.href === items[0]?.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className="flex min-h-touch flex-1 flex-col items-center justify-center gap-1 py-2 text-caption transition-colors"
            >
              <span
                className={cn(
                  "flex h-8 w-11 items-center justify-center rounded-pill transition-colors",
                  isActive ? "bg-primary-light text-primary" : "text-neutral-400",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 2} aria-hidden="true" />
              </span>
              <span className={cn("leading-none", isActive ? "font-semibold text-primary" : "text-neutral-500")}>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
