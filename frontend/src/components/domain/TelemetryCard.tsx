import { Activity } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { VitalTiles } from "./VitalTiles";
import { DEVICE_FRESHNESS_META } from "@/lib/severity";
import type { LatestVitals } from "@/types/api";

/**
 * Current telemetry with an explicit freshness state and measurement time.
 * Missing values render as "Not available", never as a number; data that is
 * stale, offline or simulated is labelled as such.
 */
export function TelemetryCard({ vitals, elderFriendly = false }: { vitals: LatestVitals; elderFriendly?: boolean }) {
  const fresh = DEVICE_FRESHNESS_META[vitals.freshness];
  return (
    <Card>
      <CardHeader
        title={elderFriendly ? "Latest readings" : "Current telemetry"}
        icon={Activity}
        action={<Badge icon={fresh.icon} label={fresh.label} className={fresh.badgeClass} />}
      />
      <VitalTiles vitals={vitals} large={elderFriendly} />
      {vitals.freshness !== "ONLINE" && vitals.freshness !== "NO_DATA" && (
        <p className="mt-3 text-[13px] text-warning">These readings are not current. The wearable normally reports about every 20 seconds.</p>
      )}
    </Card>
  );
}
