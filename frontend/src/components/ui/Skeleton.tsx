import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-sm bg-neutral-200", className)} aria-hidden="true" />;
}

export function CardSkeleton() {
  return (
    <div className="rounded-card border border-neutral-200 bg-surface p-4 shadow-card">
      <Skeleton className="mb-3 h-5 w-1/3" />
      <Skeleton className="mb-2 h-8 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}
