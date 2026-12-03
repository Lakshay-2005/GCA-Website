import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CardSkeleton } from "./Skeleton";
import { ErrorState } from "./ErrorState";
import { EmptyState } from "./EmptyState";
import type { IllustrationName } from "@/components/brand/Illustration";

interface AsyncViewProps<T> {
  isLoading: boolean;
  error: string | null;
  data: T | null;
  onRetry?: () => void;
  isEmpty?: (data: T) => boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyIcon?: LucideIcon;
  emptyIllustration?: IllustrationName;
  emptyAction?: ReactNode;
  children: (data: T) => ReactNode;
  loadingFallback?: ReactNode;
}

/** Wires the standard loading → error → empty → content sequence required on every screen (docs/13 §3). */
export function AsyncView<T>({
  isLoading,
  error,
  data,
  onRetry,
  isEmpty,
  emptyTitle = "Nothing to show yet",
  emptyDescription,
  emptyIcon,
  emptyIllustration,
  emptyAction,
  children,
  loadingFallback,
}: AsyncViewProps<T>) {
  if (isLoading) return <>{loadingFallback ?? <CardSkeleton />}</>;
  if (error) return <ErrorState description={error} onRetry={onRetry} />;
  if (data === null || data === undefined) return <EmptyState title={emptyTitle} description={emptyDescription} icon={emptyIcon} illustration={emptyIllustration} action={emptyAction} />;
  if (isEmpty?.(data)) return <EmptyState title={emptyTitle} description={emptyDescription} icon={emptyIcon} illustration={emptyIllustration} action={emptyAction} />;
  return <>{children(data)}</>;
}
