"use client";

import { Activity, BrainCircuit, CircleSlash, Clock, FlaskConical, HeartPulse, Loader2, ShieldAlert, Watch } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { useFetch } from "@/hooks/useFetch";
import { TelemetryApi } from "@/lib/api/endpoints";
import { cn, timeAgo } from "@/lib/utils";
import type { DetectorDetection, DetectorStatus } from "@/types/api";

const SENSOR_TEXT: Record<string, string> = {
  check_fit: "Check how the band fits: the signal has been poor",
  wear_reminder: "The band looks like it is not being worn",
  connection: "The band has not been sending data",
};
const SENSOR_STATUS: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "Sensor signal looks fine", ok: true },
  poor_signal: { text: "Poor sensor signal. Check the fit", ok: false },
  stuck: { text: "The sensor seems stuck. Check the fit", ok: false },
  off_wrist: { text: "Band is off the wrist", ok: false },
  suspect_offwrist: { text: "Band may be off the wrist", ok: false },
  no_data: { text: "No recent data", ok: false },
};

function describe(d: DetectorDetection): string {
  if (d.kind === "sensor") return SENSOR_TEXT[d.rule] ?? "Sensor notice";
  const what = d.channel === "hr" ? "Heart rate" : "Oxygen";
  if (d.kind === "personal") return `${what} outside this person's usual pattern`;
  return d.tier === "urgent" ? `${what} reached an urgent fixed-rule level` : `${what} worth a look today`;
}

const KIND = {
  personal: { label: "Personal model", icon: BrainCircuit, tint: "bg-primary-light text-primary-hover" },
  safety: { label: "Fixed rule", icon: ShieldAlert, tint: "bg-warning-light text-warning" },
  sensor: { label: "Band", icon: Watch, tint: "bg-info-light text-info" },
} as const;

type Phase = "off" | "waiting" | "pending" | "unavailable" | "learning" | "running";

function phaseOf(s: DetectorStatus): Phase {
  if (!s.configured) return "off";
  if (s.band.extendedReadings7d === 0) return "waiting";
  const a = s.assessment;
  if (!a) return "pending";
  if (a.state === "error" || a.state === "unavailable") return "unavailable";
  return a.result?.state === "ready" ? "running" : "learning";
}

const PHASE: Record<Phase, { label: string; icon: typeof Activity; className: string }> = {
  off: { label: "Not enabled", icon: CircleSlash, className: "bg-neutral-100 text-neutral-600" },
  waiting: { label: "Waiting for the band", icon: Watch, className: "bg-neutral-100 text-neutral-600" },
  pending: { label: "Starting", icon: Loader2, className: "bg-neutral-100 text-neutral-600" },
  unavailable: { label: "Detector unavailable", icon: CircleSlash, className: "bg-warning-light text-warning" },
  learning: { label: "Learning", icon: Clock, className: "bg-info-light text-info" },
  running: { label: "Running", icon: Activity, className: "bg-success-light text-success" },
};

function Lane({ icon: Icon, title, value, tint }: { icon: typeof Activity; title: string; value: string; tint: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-neutral-200/80 bg-surface-2 p-3">
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tint)}>
        <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-caption font-semibold uppercase tracking-[0.06em] text-neutral-500">{title}</span>
        <span className="block truncate text-secondary font-semibold text-neutral-900">{value}</span>
      </span>
    </div>
  );
}

function Body({ s }: { s: DetectorStatus }) {
  const phase = phaseOf(s);
  const a = s.assessment;
  const r = phase === "unavailable" ? null : a?.result ?? null;

  if (phase === "off") return <p className="text-secondary text-neutral-600">The detector is not enabled on this server. The usual range above still works.</p>;
  if (phase === "waiting")
    return (
      <p className="text-secondary text-neutral-700">
        The band must run firmware 0.6.0 or newer, which also reports movement and signal quality. Until it does, the detector cannot run. The usual range above still works.
      </p>
    );

  const personalFlags = s.detections.filter((d) => d.kind === "personal").length;
  const safetyFlags = s.detections.filter((d) => d.kind === "safety").length;
  const sensor = r?.sensor ? SENSOR_STATUS[r.sensor.latestStatus] ?? { text: r.sensor.latestStatus, ok: false } : null;
  const days = r ? Math.min(r.daysOfData, r.calibrationDays) : 0;

  return (
    <div className="flex flex-col gap-4">
      {phase === "unavailable" && (
        <div role="status" className="rounded-2xl bg-warning-light p-4 text-secondary text-neutral-800">
          <p className="font-bold text-warning">Detector unavailable</p>
          <p className="mt-0.5">
            It could not check this person {a ? timeAgo(a.computedAt) : "recently"}. This is <strong>not</strong> a sign that everything is normal. It retries every 15 minutes; fixed safety alerts from the band are unaffected.
          </p>
        </div>
      )}
      {phase === "pending" && <p className="text-secondary text-neutral-600">Not run yet. It runs every 15 minutes.</p>}

      {phase === "learning" && r && (
        <div className="flex flex-col gap-2">
          <p className="text-secondary font-semibold text-neutral-900">
            Learning this person&apos;s pattern: day {days} of {r.calibrationDays}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-200" role="progressbar" aria-valuemin={0} aria-valuemax={r.calibrationDays} aria-valuenow={days}>
            <div className="h-full rounded-full bg-info" style={{ width: `${Math.min(100, (days / Math.max(1, r.calibrationDays)) * 100)}%` }} />
          </div>
          <p className="text-caption text-neutral-500">Only days with enough good band data count. The fixed rules already run.</p>
        </div>
      )}

      {(phase === "learning" || phase === "running") && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Lane icon={BrainCircuit} title="Personal model" value={phase === "running" ? (personalFlags ? `${personalFlags} recent flag${personalFlags > 1 ? "s" : ""}` : "Nothing flagged") : "Still learning"} tint={KIND.personal.tint} />
          <Lane icon={HeartPulse} title="Fixed rules" value={safetyFlags ? `${safetyFlags} recent finding${safetyFlags > 1 ? "s" : ""}` : "Nothing flagged"} tint={KIND.safety.tint} />
          <Lane icon={Watch} title="Band" value={sensor?.text ?? "No status yet"} tint={sensor && !sensor.ok ? "bg-warning-light text-warning" : KIND.sensor.tint} />
        </div>
      )}

      {s.detections.length > 0 && (
        <div>
          <p className="mb-1.5 text-overline uppercase text-neutral-500">{phase === "unavailable" ? "Earlier findings" : "Recent findings"}</p>
          <ul className="flex flex-col divide-y divide-neutral-200/70">
            {s.detections.slice(0, 8).map((d) => {
              const k = KIND[d.kind];
              return (
                <li key={d.id} className="flex items-center gap-3 py-2">
                  <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", d.tier === "urgent" ? "bg-emergency-light text-emergency" : k.tint)}>
                    <k.icon className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 text-secondary text-neutral-800">
                    <span className="sr-only">{k.label}: </span>
                    {describe(d)}
                  </span>
                  <span className="shrink-0 text-caption text-neutral-500">{timeAgo(d.firedAt)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {phase === "running" && a && <p className="text-caption text-neutral-500">Last checked {timeAgo(a.computedAt)} · model {r?.model}</p>}
    </div>
  );
}

/**
 * Shadow-mode view of the personal detector (GRU + fixed safety rules). Findings are NOT alerts:
 * nobody is notified, and the model has only been tested on simulated data. Caregiver-only.
 * Raw model scores are never shown.
 */
export function DetectorCard({ elderId }: { elderId: string }) {
  const { data, isLoading, error } = useFetch<DetectorStatus>(() => TelemetryApi.detector(elderId), [elderId]);
  const phase = data ? phaseOf(data) : null;
  const p = phase ? PHASE[phase] : null;
  return (
    <Card>
      <CardHeader
        title="Personal detector"
        subtitle="Testing · shadow mode"
        icon={FlaskConical}
        action={p ? <Badge icon={p.icon} label={p.label} className={p.className} /> : undefined}
      />
      <p className="mb-4 rounded-2xl bg-neutral-100 p-3 text-secondary text-neutral-700">
        Findings here are <strong>not alerts</strong> and nobody is notified. The model has only been tested on simulated people, so it is being compared with what really happens before anyone relies on it.
      </p>
      {isLoading && <p className="text-secondary text-neutral-500">Loading…</p>}
      {error && (
        <p className="rounded-2xl bg-warning-light p-3 text-secondary text-neutral-800">
          <strong className="text-warning">Detector status unavailable.</strong> This is not a sign that everything is normal.
        </p>
      )}
      {data && <Body s={data} />}
    </Card>
  );
}
