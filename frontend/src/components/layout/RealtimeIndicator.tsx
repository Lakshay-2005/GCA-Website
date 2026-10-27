"use client";

import { useRealtimeStatus } from "@/hooks/useRealtimeEvent";
import { cn } from "@/lib/utils";

const LABEL = {
  live: "Live updates on",
  connecting: "Connecting…",
  reconnecting: "Reconnecting — data may be delayed",
  offline: "Live updates off — refresh to update",
} as const;

const DOT = {
  live: "bg-success",
  connecting: "bg-warning",
  reconnecting: "bg-warning",
  offline: "bg-neutral-400",
} as const;

/** Truthful realtime state; screens still load over REST, so "offline" means "not live", not "broken". */
export function RealtimeIndicator({ className }: { className?: string }) {
  const status = useRealtimeStatus();
  return (
    <p role="status" aria-live="polite" className={cn("flex items-center gap-2 text-[12.5px] font-medium text-neutral-500", className)}>
      <span aria-hidden="true" className="relative flex h-2 w-2">
        {status === "live" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50" />}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", DOT[status])} />
      </span>
      {LABEL[status]}
    </p>
  );
}

/** Dot-only variant for the phone header; the label stays available to screen readers. */
export function RealtimeDot() {
  const status = useRealtimeStatus();
  return (
    <span role="status" aria-live="polite" title={LABEL[status]} className="flex items-center">
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", DOT[status])} />
      <span className="sr-only">{LABEL[status]}</span>
    </span>
  );
}
