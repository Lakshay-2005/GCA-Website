import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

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
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  size?: "default" | "elder";
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="mb-1.5 inline-flex min-h-touch items-center gap-1 rounded-md text-secondary font-medium text-neutral-600 hover:text-neutral-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <h1 className={cn("text-neutral-900", size === "elder" ? "text-elder-heading" : "text-page-heading")}>{title}</h1>
        {description && <p className={cn("mt-1 text-neutral-600", size === "elder" ? "text-elder-body" : "text-secondary")}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
