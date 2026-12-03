import type { HTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  padding?: "default" | "compact" | "none";
  elevated?: boolean;
}

/** Base card container (docs/12 §10) — consistent radius, subtle border, restrained elevation. */
export function Card({ children, className, padding = "default", elevated = false, ...props }: CardProps) {
  const paddingClass = padding === "none" ? "" : padding === "compact" ? "p-4" : "p-5 sm:p-6";
  return (
    <div
      className={cn(
        "rounded-card border border-neutral-200/80 bg-surface",
        elevated ? "shadow-raised" : "shadow-card",
        paddingClass,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

interface CardHeaderProps {
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
  subtitle?: string;
}

/** Consistent card header: icon + title (+ optional subtitle), with a right-aligned action slot. */
export function CardHeader({ title, icon: Icon, action, subtitle }: CardHeaderProps) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        {Icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary-hover">
            <Icon className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden="true" />
          </span>
        )}
        <div>
          <h3 className="text-card-heading tracking-tight text-neutral-900">{title}</h3>
          {subtitle && <p className="text-caption text-neutral-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function CardHeading({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn("text-card-heading text-neutral-900", className)}>{children}</h3>;
}

/** Prominent numeric value for vitals/stats, with a label beneath (docs "Health numbers should feel prominent"). */
export function Stat({ value, unit, label, size = "default" }: { value: ReactNode; unit?: string; label: string; size?: "default" | "sm" }) {
  return (
    <div>
      <p className="flex items-baseline gap-1 text-neutral-900">
        <span className={cn("tabular", size === "sm" ? "text-stat-sm" : "text-stat")}>{value}</span>
        {unit && <span className="text-secondary font-medium text-neutral-500">{unit}</span>}
      </p>
      <p className="text-secondary text-neutral-500">{label}</p>
    </div>
  );
}
