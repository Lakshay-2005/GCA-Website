"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { isNavActive, type NavItem } from "@/lib/navigation";

/** Floating frosted tab bar for phones and tablets (<1024px), clear of the home indicator. */
export function BottomNav({ items, large = false }: { items: NavItem[]; large?: boolean }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
      <div className="mx-auto flex max-w-md items-stretch rounded-[32px] border border-neutral-200/80 bg-surface p-1.5 shadow-bar">
        {items.map((item) => {
          const isActive = isNavActive(pathname, item.href, item.href === items[0]?.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "pressable relative flex flex-1 flex-col items-center justify-center gap-1 rounded-[26px]",
                large ? "min-h-[64px]" : "min-h-[56px]",
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="tab-active"
                  className="absolute inset-0 rounded-[26px] bg-primary-light"
                  transition={{ type: "spring", stiffness: 520, damping: 40 }}
                />
              )}
              <Icon
                className={cn("relative transition-colors", large ? "h-6 w-6" : "h-[22px] w-[22px]", isActive ? "text-primary-hover" : "text-neutral-500")}
                strokeWidth={isActive ? 2.4 : 2}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "relative leading-none transition-colors",
                  large ? "text-[14px]" : "text-[11.5px]",
                  isActive ? "font-extrabold text-primary-hover" : "font-semibold text-neutral-500",
                )}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
