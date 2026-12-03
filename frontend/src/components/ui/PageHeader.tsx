import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Illustration, type IllustrationName } from "@/components/brand/Illustration";

/**
 * Standard page header: optional back link, title, one-line context and a
 * right-aligned action area that wraps under the title on narrow screens.
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  size = "default",
  art,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  size?: "default" | "elder";
  /** A gouache object beside the title on wider screens. */
  art?: IllustrationName;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="pressable -ml-2 mb-2 inline-flex min-h-touch items-center gap-1 rounded-full px-2 text-[15px] font-semibold text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <h1 className={cn("text-neutral-900", size === "elder" ? "text-elder-heading sm:text-elder-display" : "text-page-heading tracking-tight sm:text-[32px] sm:leading-[38px]")}>{title}</h1>
        {description && <p className={cn("mt-1.5 max-w-2xl text-neutral-500", size === "elder" ? "text-elder-body" : "text-[15px]")}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {art && !actions && (
        <span className="leaf-frame-sm hidden h-24 w-28 shrink-0 items-center justify-center bg-primary-light/70 sm:flex" aria-hidden="true">
          <Illustration name={art} size={140} className="h-[4.5rem] w-[4.5rem]" />
        </span>
      )}
    </header>
  );
}
