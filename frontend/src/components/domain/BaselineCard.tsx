"use client";

import { LineChart } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { useFetch } from "@/hooks/useFetch";
import { TelemetryApi } from "@/lib/api/endpoints";
import { cn } from "@/lib/utils";
import type { BaselineBlock, BaselineRange, PersonalBaseline } from "@/types/api";

const BLOCK_LABEL: Record<BaselineBlock, string> = { night: "Night", morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
const LEVEL = {
  usual: { label: "Within usual range", className: "bg-success/10 text-success" },
  watch: { label: "A little unusual", className: "bg-warning/10 text-warning" },
  unusual: { label: "Outside usual range", className: "bg-warning/15 text-warning" },
} as const;

const band = (r: BaselineRange | null, unit: string) => (r ? `${Math.round(r.median - 2 * r.spread)}–${Math.round(r.median + 2 * r.spread)}${unit}` : "–");

/**
 * The elder's own "usual range", learned from their real wearable readings.
 * Shown only when a baseline exists; while collecting it shows honest progress.
 * Informational only: never a diagnosis and it does not raise alerts.
 */
export function BaselineCard({ elderId }: { elderId: string }) {
  const { data, isLoading, error } = useFetch<PersonalBaseline>(() => TelemetryApi.baseline(elderId), [elderId]);

  return (
    <Card>
      <CardHeader
        title="Usual range"
        icon={LineChart}
        action={data?.state === "ready" && data.current ? <Badge label={LEVEL[data.current.level].label} className={LEVEL[data.current.level].className} /> : undefined}
      />
      {isLoading && <p className="text-secondary text-neutral-500">Loading…</p>}
      {error && <p className="text-secondary text-neutral-500">The usual range is not available right now.</p>}
      {data?.state === "not_configured" && <p className="text-secondary text-neutral-600">{data.message}</p>}
      {data?.state === "collecting" && (
        <div className="flex flex-col gap-2">
          <p className="text-body font-semibold text-neutral-900">
            Learning: {data.qualifiedDays} of {data.requiredDays} days
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-200" role="progressbar" aria-valuemin={0} aria-valuemax={data.requiredDays} aria-valuenow={data.qualifiedDays}>
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (data.qualifiedDays / data.requiredDays) * 100)}%` }} />
          </div>
          <p className="text-secondary text-neutral-600">
            A day counts when the wearable reports for most of it. Simulated readings are never used. Until then, only the fixed alert rules apply.
          </p>
        </div>
      )}
      {data?.state === "ready" && data.baseline && (
        <div className="flex flex-col gap-3">
          <p className="text-secondary text-neutral-700">{data.message}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-secondary">
              <thead>
                <tr className="text-left text-neutral-600">
                  <th className="py-1 pr-3 font-medium">Time of day</th>
                  <th className="py-1 pr-3 font-medium">Heart rate</th>
                  <th className="py-1 font-medium">Oxygen</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(BLOCK_LABEL) as BaselineBlock[]).map((b) => (
                  <tr key={b} className={cn("border-t border-neutral-200/70", data.current?.block === b && "font-semibold text-neutral-900")}>
                    <td className="py-1.5 pr-3">{BLOCK_LABEL[b]}</td>
                    <td className="tabular py-1.5 pr-3">{band(data.baseline![b].heartRate, " bpm")}</td>
                    <td className="tabular py-1.5">{band(data.baseline![b].spo2, "%")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-caption text-neutral-500">Based on the last {data.requiredDays} days of this person&apos;s own readings. Informational only, not a diagnosis.</p>
        </div>
      )}
    </Card>
  );
}
