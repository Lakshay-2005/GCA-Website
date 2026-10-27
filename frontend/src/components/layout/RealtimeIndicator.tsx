"use client";

import { useRealtimeStatus } from "@/hooks/useRealtimeEvent";
import { cn } from "@/lib/utils";

const LABEL = {
  live: "Live updates on",
  connecting: "Connecting…",
  reconnecting: "Reconnecting — data may be delayed",
  offline: "Live updates off — refresh to update",
} as const;

/** Truthful realtime state; screens still load over REST, so "offline" means "not live", not "broken". */
export function RealtimeIndicator({ tone = "surface" }: { tone?: "surface" | "ink" }) {
  const status = useRealtimeStatus();
  return (
    <p role="status" aria-live="polite" className={cn("flex items-center gap-2 text-caption", tone === "ink" ? "text-white/60" : "text-neutral-600")}>
      <span
        aria-hidden="true"
        className={cn(
          "h-2 w-2 rounded-pill",
          status === "live" && "bg-success",
          (status === "connecting" || status === "reconnecting") && "bg-warning",
          status === "offline" && "bg-neutral-400",
        )}
      />
      {LABEL[status]}
    </p>
  );
}
