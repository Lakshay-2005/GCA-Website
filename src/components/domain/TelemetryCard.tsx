import { Activity, TriangleAlert } from "lucide-react";
import { Card, CardHeader, Stat } from "../ui/Card";
import { timeAgo } from "@/lib/utils";
import type { LatestVitals } from "@/types/api";

/**
 * Displays current-prototype telemetry (heart rate, SpO₂, fall status, Wi-Fi RSSI)
 * as near-real-time data with an explicit freshness indicator (docs/12 §13-14,
 * docs/13 §4). Never labels stale telemetry as current.
 */
export function TelemetryCard({ vitals, elderFriendly = false }: { vitals: LatestVitals; elderFriendly?: boolean }) {
  const isStale = vitals.freshness !== "ONLINE";

  return (
    <Card>
      <CardHeader title="Current Health" icon={Activity} />

      <div className="grid grid-cols-2 gap-4">
        <Stat value={vitals.heartRate ?? "—"} unit="BPM" label="Heart Rate" size={elderFriendly ? "default" : "sm"} />
        <Stat value={vitals.spo2 ?? "—"} unit="%" label="SpO₂" size={elderFriendly ? "default" : "sm"} />
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3">
        <p className={isStale ? "flex items-center gap-1.5 text-secondary font-medium text-warning" : "text-secondary text-neutral-500"}>
          {isStale && <TriangleAlert className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />}
          Updated {timeAgo(vitals.timestamp)}
        </p>
      </div>
      {isStale && <p className="mt-1 text-caption text-warning">Telemetry may be outdated — readings update near-real-time (~20s).</p>}
    </Card>
  );
}
