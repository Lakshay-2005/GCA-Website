import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A boxed section of a home screen: a quiet header row (title, optional count, optional link)
 * over its content. Every home screen uses the same box so sections read as separate blocks.
 */
export function Panel({
  id,
  title,
  meta,
  href,
  linkLabel,
  children,
  className,
  bodyClassName,
}: {
  id: string;
  title: string;
  meta?: ReactNode;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col rounded-2xl border border-neutral-200/80 bg-surface shadow-card", className)}>
      <header className="flex min-h-[56px] items-center justify-between gap-3 border-b border-neutral-200/70 px-5">
        <h2 id={id} className="flex items-baseline gap-2 text-[15px] font-semibold text-neutral-900">
          {title}
          {meta !== undefined && <span className="tabular font-mono text-[13px] font-normal text-neutral-500">{meta}</span>}
        </h2>
        {href && (
          <Link
            href={href}
            className="-mr-2 inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-primary transition-colors hover:bg-primary-light"
          >
            {linkLabel} <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        )}
      </header>
      <div className={cn("flex-1 p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A compact figure for a home-screen stat row: label, number, and what it means. */
export function StatTile({ label, value, note, tone = "neutral" }: { label: string; value: ReactNode; note?: string; tone?: "neutral" | "alert" | "warn" }) {
  return (
    <div className="rounded-2xl border border-neutral-200/80 bg-surface p-4 shadow-card sm:p-5">
      <p className="text-[13px] text-neutral-500">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-[28px] font-semibold leading-8",
          tone === "alert" ? "text-emergency" : tone === "warn" ? "text-warning" : "text-neutral-900",
        )}
      >
        {value}
      </p>
      {note && <p className="mt-1 truncate text-[13px] text-neutral-500">{note}</p>}
    </div>
  );
}
