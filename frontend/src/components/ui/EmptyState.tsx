import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
}

/** Standard empty state (docs/12 §18, docs/13 §41). */
export function EmptyState({ title, description, action, icon: Icon = Inbox }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-neutral-300 px-6 py-12 text-center">
      <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-pill bg-neutral-100 text-neutral-400">
        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="text-card-heading text-neutral-800">{title}</p>
      {description && <p className="max-w-xs text-secondary text-neutral-500">{description}</p>}
      {action}
    </div>
  );
}
