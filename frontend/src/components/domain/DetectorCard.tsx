"use client";

import { BrainCircuit } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { useFetch } from "@/hooks/useFetch";
import { TelemetryApi } from "@/lib/api/endpoints";
import { timeAgo } from "@/lib/utils";
import type { DetectorDetection, DetectorStatus } from "@/types/api";

const SENSOR_TEXT: Record<string, string> = {
  check_fit: "Check how the band fits: the signal has been poor.",
  wear_reminder: "The band looks like it is not being worn.",
  connection: "The band has not been sending data.",
};
const SENSOR_STATUS: Record<string, string> = {
  ok: "Sensor signal looks fine",
  poor_signal: "Poor sensor signal. Check the fit.",
  stuck: "The sensor seems stuck. Check the fit.",
  off_wrist: "Band is off the wrist",
  suspect_offwrist: "Band may be off the wrist",
  no_data: "No recent data",
};

function describe(d: DetectorDetection): string {
  if (d.kind === "sensor") return SENSOR_TEXT[d.rule] ?? "Sensor notice";
  const what = d.channel === "hr" ? "heart rate" : "oxygen";
  if (d.kind === "personal") return `Personal model: ${what} outside this person's usual pattern`;
  return d.tier === "urgent" ? `Fixed rule: ${what} at an urgent level` : `Fixed rule: ${what} worth a look today`;
}

function body(s: DetectorStatus) {
  if (!s.configured) return <p className="text-secondary text-neutral-600">The detector is not enabled on this server.</p>;
  if (s.band.extendedReadings7d === 0)
    return (
      <p className="text-secondary text-neutral-700">
        Waiting for the wearable. It must run firmware 0.6.0 or newer, which also reports movement and signal quality. Until it does, the detector cannot run, and the usual range above still works.
      </p>
    );
  const a = s.assessment;
  const r = a?.result;
  return (
    <div className="flex flex-col gap-3">
      {!a && <p className="text-secondary text-neutral-600">Not run yet. It runs every 15 minutes.</p>}
      {a?.state === "error" && <p className="text-secondary text-warning">The last run failed ({a.error ?? "unknown error"}). It will try again shortly.</p>}
      {r?.state === "collecting" && (
        <p className="text-secondary text-neutral-700">
          Learning this person&apos;s pattern from the band: {Math.min(r.daysOfData, r.calibrationDays)} of {r.calibrationDays} days. The fixed rules below already run.
        </p>
      )}
      {r?.state === "ready" && <p className="text-secondary text-neutral-700">Running. Last checked {timeAgo(a!.computedAt)}.</p>}
      {r?.sensor && <p className="text-caption text-neutral-600">{SENSOR_STATUS[r.sensor.latestStatus] ?? r.sensor.latestStatus}</p>}
      {s.detections.length > 0 ? (
        <ul className="flex flex-col divide-y divide-neutral-200/70">
          {s.detections.slice(0, 8).map((d) => (
            <li key={d.id} className="flex items-baseline justify-between gap-3 py-1.5 text-secondary">
              <span className="text-neutral-800">{describe(d)}</span>
              <span className="shrink-0 text-caption text-neutral-500">{timeAgo(d.firedAt)}</span>
            </li>
          ))}
        </ul>
      ) : (
        a?.state !== "error" && <p className="text-secondary text-neutral-600">Nothing flagged so far.</p>
      )}
    </div>
  );
}

/**
 * Shadow-mode view of the personal detector (GRU + fixed safety rules). Findings are NOT alerts:
 * nobody is notified, and the model has only been tested on simulated data. Caregiver-only.
 */
export function DetectorCard({ elderId }: { elderId: string }) {
  const { data, isLoading, error } = useFetch<DetectorStatus>(() => TelemetryApi.detector(elderId), [elderId]);
  return (
    <Card>
      <CardHeader title="Personal detector (testing)" icon={BrainCircuit} action={<Badge label="Shadow mode" className="bg-neutral-200 text-neutral-700" />} />
      <p className="mb-3 rounded-xl bg-neutral-100 p-3 text-secondary text-neutral-700">
        These findings are not alerts and nobody is notified. The model has only been tested on simulated data, so it is being compared with what really happens before anyone relies on it.
      </p>
      {isLoading && <p className="text-secondary text-neutral-500">Loading…</p>}
      {error && <p className="text-secondary text-neutral-500">The detector status is not available right now.</p>}
      {data && body(data)}
    </Card>
  );
}
