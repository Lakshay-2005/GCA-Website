import type { ReactNode } from "react";
import { Inbox, type LucideIcon } from "lucide-react";
import { Illustration, type IllustrationName } from "@/components/brand/Illustration";

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
  /** A gouache object instead of the icon chip, for warm, people-facing empty states. */
  illustration?: IllustrationName;
}

/** Standard empty state (docs/12 §18, docs/13 §41). */
export function EmptyState({ title, description, action, icon: Icon = Inbox, illustration }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-neutral-300 bg-surface/40 px-6 py-12 text-center">
      {illustration ? (
        <span className="mb-2 flex h-28 w-28 items-center justify-center rounded-full bg-primary-light/60">
          <Illustration name={illustration} size={160} className="h-24 w-24" />
        </span>
      ) : (
        <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-pill bg-neutral-100 text-neutral-500">
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      )}
      <p className="text-card-heading text-neutral-900">{title}</p>
      {description && <p className="max-w-xs text-secondary text-neutral-500">{description}</p>}
      {action}
    </div>
  );
}
