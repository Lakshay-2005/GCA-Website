import { Activity, FlaskConical, TriangleAlert } from "lucide-react";
import { Card, CardHeader, Stat } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { DEVICE_FRESHNESS_META } from "@/lib/severity";
import { formatDateTime, timeAgo } from "@/lib/utils";
import type { LatestVitals } from "@/types/api";

/**
 * Current telemetry with an explicit freshness state and measurement time.
 * Missing values render as "Not available", never as a number; data that is
 * stale, offline or simulated is labelled as such.
 */
export function TelemetryCard({ vitals, elderFriendly = false }: { vitals: LatestVitals; elderFriendly?: boolean }) {
  const fresh = DEVICE_FRESHNESS_META[vitals.freshness];
  const notCurrent = vitals.freshness !== "ONLINE";
  const size = elderFriendly ? "default" : "sm";

  return (
    <Card>
      <CardHeader
        title={elderFriendly ? "Latest readings" : "Current telemetry"}
        icon={Activity}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            {vitals.simulated && <Badge icon={FlaskConical} label="Simulated" className="bg-info-light text-info" />}
            <Badge icon={fresh.icon} label={fresh.label} className={fresh.badgeClass} />
          </div>
        }
      />

      {vitals.freshness === "NO_DATA" ? (
        <p className={elderFriendly ? "text-elder-body text-neutral-600" : "text-secondary text-neutral-600"}>No readings received from the wearable yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Stat value={vitals.heartRate ?? <Unavailable />} unit={vitals.heartRate !== null ? "BPM" : undefined} label="Heart rate" size={size} />
          <Stat value={vitals.spo2 ?? <Unavailable />} unit={vitals.spo2 !== null ? "%" : undefined} label="SpO₂" size={size} />
        </div>
      )}

      {vitals.timestamp && (
        <div className="mt-4 border-t border-neutral-100 pt-3">
          <p className={notCurrent ? "flex items-center gap-1.5 text-secondary font-medium text-warning" : "text-secondary text-neutral-500"}>
            {notCurrent && <TriangleAlert className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />}
            Measured {timeAgo(vitals.timestamp)}
            <span className="sr-only"> ({formatDateTime(vitals.timestamp)})</span>
          </p>
          {notCurrent && <p className="mt-1 text-caption text-warning">These readings are not current. The wearable normally reports about every 20 seconds.</p>}
        </div>
      )}
      {vitals.simulated && (
        <p className="mt-2 text-caption text-info">Development data from the simulator — not from a real sensor.</p>
      )}
    </Card>
  );
}

function Unavailable() {
  return <span className="text-body font-medium text-neutral-500">Not available</span>;
}
