"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import { Activity, AlertTriangle, BellOff, CheckCircle2, FlaskConical, Info, RefreshCw, ShieldCheck, Tag, Watch } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { cn, timeAgo } from "@/lib/utils";
import card from "@/data/model-card.json";
import type { AdminElderView, MlDriftReport, MlMonitoringOverview } from "@/types/api";

type Summ = { events: number; detected: number; recall: number | null; faPerPersonDay: number | null; precision: number | null; medianDelayH: number | null };
type Cohort = (typeof card)["test"];

const pct = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const num = (x: number | null | undefined, d = 3) => (x == null ? "–" : x.toFixed(d));

/**
 * Admin view of the personal-baseline detector: what the model is and how it was chosen (model card,
 * from the recorded pipeline run), live data health per band, weekly drift, and pilot labels.
 * Shadow mode: the detector never alerts anyone and no raw model score is shown anywhere.
 */
export default function AdminDetectorPage() {
  const data = useFetch<MlMonitoringOverview>(() => AdminApi.mlMonitoring(), []);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Personal detector"
        description="How the model was chosen, how the bands are doing, and whether live data still looks like what it was trained on."
        art="wristband"
      />
      <PolicyStrip />
      <Tabs
        tabs={[
          { id: "card", label: "Model card", content: <ModelCard /> },
          { id: "health", label: "Data health", content: <Live data={data}>{(d) => <DataHealth d={d} onReload={data.reload} />}</Live> },
          { id: "drift", label: "Drift", content: <Live data={data}>{(d) => <Drift reports={d.driftReports} onReload={data.reload} />}</Live> },
          { id: "labels", label: "Pilot labels", content: <Live data={data}>{(d) => <Labels count={d.labels} onSaved={data.reload} />}</Live> },
        ]}
      />
    </div>
  );
}

function Live({ data, children }: { data: ReturnType<typeof useFetch<MlMonitoringOverview>>; children: (d: MlMonitoringOverview) => ReactNode }) {
  return (
    <AsyncView data={data.data} isLoading={data.isLoading} error={data.error} onRetry={data.reload}>
      {children}
    </AsyncView>
  );
}

function PolicyStrip() {
  const items = [
    { icon: FlaskConical, label: "Shadow mode: findings are logged, caregivers see them labelled “testing”" },
    { icon: BellOff, label: "Never creates an alert or contacts anyone" },
    { icon: ShieldCheck, label: "SpO₂ scale fixed at 1 (scale 2 is a clinician decision)" },
    { icon: Info, label: "Thresholds: placeholder until clinician sign-off" },
  ];
  return (
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(({ icon: Icon, label }) => (
        <li key={label} className="flex items-start gap-2.5 rounded-xl border border-neutral-200/80 bg-white/70 px-3.5 py-3 text-secondary text-neutral-700 dark:bg-neutral-900/40">
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------------------- model card */

function ModelCard() {
  const t = card.test;
  const shared = t.sharedBaseline;
  const gru = t.personalOnly;
  const best = Math.max(...card.leaderboard.map((r) => r.recall ?? 0));
  return (
    <div className="flex flex-col gap-5">
      <Card className="leaf-frame">
        <p className="text-overline uppercase text-primary">Why a personal baseline</p>
        <h2 className="mt-1 text-section-heading text-neutral-900">The same rules for everyone miss most of what matters for one person.</h2>
        <p className="mt-2 max-w-3xl text-body text-neutral-600">
          On {t.people} held-out simulated people, one shared threshold caught {shared.detected} of {shared.events} health events. The model that first learns each
          person&apos;s own normal for 14 days caught {gru.detected} of {gru.events}, with fewer false flags.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Versus label="Shared thresholds (baseline A)" s={shared} tone="neutral" />
          <Versus label="Personal GRU, 14-day calibration (chosen)" s={gru} tone="primary" />
        </div>
        <p className="mt-3 text-caption text-neutral-500">Final test set, run once (touch 1) on 2026-12-03. Personal path only; the safety rules run alongside it. Synthetic data, not patients.</p>
      </Card>

      <Card>
        <CardHeader title="Every option, same validation people" subtitle="23 events in 20 people. Thresholds picked for ≤ 0.10 false flags per person-day." icon={Activity} />
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-secondary">
            <thead>
              <tr className="text-left text-caption uppercase tracking-wide text-neutral-500">
                <th className="px-2 py-2 font-semibold">Detector</th>
                <th className="w-[34%] px-2 py-2 font-semibold">Events caught</th>
                <th className="px-2 py-2 text-right font-semibold">False / person-day</th>
                <th className="px-2 py-2 text-right font-semibold">Precision</th>
                <th className="px-2 py-2 text-right font-semibold">Median delay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/70">
              {card.leaderboard.map((r) => {
                const chosen = r.detector.startsWith("G ");
                const baseline = r.detector.startsWith("A ");
                return (
                  <tr key={r.detector} className={cn(chosen && "bg-primary-light/50")}>
                    <td className="px-2 py-2.5 font-medium text-neutral-800">
                      {r.detector}
                      {chosen && <span className="ml-2 rounded-pill bg-primary px-2 py-0.5 text-caption font-semibold text-white">chosen</span>}
                      {baseline && <span className="ml-2 rounded-pill bg-neutral-200 px-2 py-0.5 text-caption font-semibold text-neutral-700">baseline</span>}
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-200/70">
                          <div className={cn("h-full rounded-full", chosen ? "bg-primary" : r.recall === best ? "bg-info" : "bg-neutral-400")} style={{ width: `${(r.recall ?? 0) * 100}%` }} />
                        </div>
                        <span className="w-12 text-right tabular-nums text-neutral-700">{r.detected}</span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{num(r.faPerPersonDay)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{pct(r.precision)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{r.medianDelayH == null ? "–" : `${r.medianDelayH} h`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-caption text-neutral-500">
          Gradient boosting caught one more event but raised three times as many false flags; the GRU was chosen at Gate C for the lower burden on families.
        </p>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <CohortCard title="Final test" note="Same population as training, people never seen. Run once." c={t} />
        <CohortCard title="Shifted population" note="Different age, device and wear habits. Shows how it degrades." c={card.shifted} />
      </div>

      {"fresh" in card && <FreshCohort />}
      {"replay" in card && <Replay />}

      <Card>
        <CardHeader title="Approval gates" subtitle="The pipeline stops at each gate until a person approves it." icon={CheckCircle2} />
        <ol className="grid gap-3 sm:grid-cols-4">
          {card.gates.map((g) => {
            const ok = g.status.startsWith("approved");
            return (
              <li key={g.gate} className={cn("rounded-xl border px-3.5 py-3", ok ? "border-success/40 bg-success-light/40" : "border-warning/50 bg-warning-light/40")}>
                <p className="text-overline uppercase text-neutral-500">Gate {g.gate}</p>
                <p className={cn("mt-1 font-semibold", ok ? "text-success" : "text-warning")}>{ok ? "Approved" : "Pending"}</p>
                <p className="text-caption text-neutral-600">{g.status.replace(/^approved\s*/, "").replace(/^pending\W*/, "")}</p>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-caption text-neutral-500">Gate D (real-world use) stays pending until a pilot with real bands and a clinician sign-off.</p>
      </Card>

      <Card>
        <CardHeader title="Frozen operating point" subtitle={card.frozen.status} icon={ShieldCheck} />
        <dl className="grid gap-3 text-secondary sm:grid-cols-4">
          <Fact k="Model" v={card.model} />
          <Fact k="Safety quality gate" v={`q ≥ ${card.frozen.safety.qualityMin}, ${card.frozen.safety.confirmMin} min confirm`} />
          <Fact k="SpO₂ scale" v={`${card.frozen.spo2Scale} (fixed)`} />
          <Fact k="Calibration" v="14 days of the person's own data" />
        </dl>
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        {card.figures.map((f) => (
          <figure key={f.src} className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-white">
            <Image src={f.src} alt={f.title} width={1200} height={800} className="h-auto w-full" />
            <figcaption className="border-t border-neutral-200/70 px-4 py-2.5 text-secondary text-neutral-700 dark:bg-neutral-900/60">{f.title}</figcaption>
          </figure>
        ))}
      </div>
      <p className="text-caption text-neutral-500">Source: {card.source}. Numbers are copied from the recorded run in ml/ml_pipeline (export_model_card.py); nothing on this tab is recomputed live.</p>
    </div>
  );
}

function Versus({ label, s, tone }: { label: string; s: Summ; tone: "neutral" | "primary" }) {
  return (
    <div className={cn("rounded-2xl border p-4", tone === "primary" ? "border-primary/40 bg-primary-light/40" : "border-neutral-200 bg-neutral-50/70 dark:bg-neutral-900/40")}>
      <p className="text-secondary font-semibold text-neutral-700">{label}</p>
      <p className={cn("mt-1 text-stat tabular-nums", tone === "primary" ? "text-primary" : "text-neutral-700")}>
        {s.detected}
        <span className="text-stat-sm text-neutral-400">/{s.events}</span>
      </p>
      <p className="text-caption text-neutral-600">
        events caught · {num(s.faPerPersonDay)} false flags per person-day · {pct(s.precision)} precision
      </p>
    </div>
  );
}

function CohortCard({ title, note, c }: { title: string; note: string; c: Cohort }) {
  const rows: [string, Summ][] = [
    ["Whole system", c.system],
    ["Personal model only", c.personalOnly],
    ["Shared thresholds", c.sharedBaseline],
  ];
  return (
    <Card>
      <CardHeader title={title} subtitle={`${c.people} people · ${note}`} icon={Activity} />
      <table className="w-full text-secondary">
        <thead>
          <tr className="text-left text-caption uppercase tracking-wide text-neutral-500">
            <th className="py-1.5 font-semibold" />
            <th className="py-1.5 text-right font-semibold">Caught</th>
            <th className="py-1.5 text-right font-semibold">False/pd</th>
            <th className="py-1.5 text-right font-semibold">Precision</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200/70">
          {rows.map(([k, s]) => (
            <tr key={k}>
              <td className="py-2 text-neutral-700">{k}</td>
              <td className="py-2 text-right tabular-nums">
                {s.detected}/{s.events}
              </td>
              <td className="py-2 text-right tabular-nums">{num(s.faPerPersonDay)}</td>
              <td className="py-2 text-right tabular-nums">{pct(s.precision)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-caption text-neutral-500">
        95% person-level bootstrap: recall {pct(c.systemCi.recall_ci[0])}–{pct(c.systemCi.recall_ci[1])}, false/pd {num(c.systemCi.fa_pd_ci[0])}–{num(c.systemCi.fa_pd_ci[1])}. Safety rules
        caught {c.safety.v3?.severeCaught}/{c.safety.v3?.severe} truly severe drops (with confirmation and clinician review).
      </p>
    </Card>
  );
}

type Fresh = {
  seed: number;
  people: number;
  personDays: number;
  note: string;
  rows: { label: string; detected: string; recall: number; recallCi: number[]; faPerPersonDay: number; faCi: number[]; precision: number | null }[];
  reviewToday: { notifications: number; perPersonDay: number; true: number };
  safetySevere: Record<string, string>;
  p088Type: { event: string; trueMin5: number; before: boolean; after: boolean; reviewToday: boolean }[];
};

function FreshCohort() {
  const f = (card as unknown as { fresh: Fresh }).fresh;
  return (
    <Card>
      <CardHeader title="Fresh cohort, frozen thresholds" subtitle={`${f.people} new simulated people (seed ${f.seed}, ${f.personDays} person-days), no retuning. ${f.note}`} icon={FlaskConical} />
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-secondary">
          <thead>
            <tr className="text-left text-caption uppercase tracking-wide text-neutral-500">
              <th className="px-2 py-1.5 font-semibold">Configuration</th>
              <th className="px-2 py-1.5 text-right font-semibold">Caught (95% CI)</th>
              <th className="px-2 py-1.5 text-right font-semibold">False / person-day (95% CI)</th>
              <th className="px-2 py-1.5 text-right font-semibold">Precision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200/70">
            {f.rows.map((r) => (
              <tr key={r.label}>
                <td className="px-2 py-2 text-neutral-700">{r.label}</td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {r.detected} <span className="text-neutral-500">({pct(r.recallCi[0])}–{pct(r.recallCi[1])})</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {num(r.faPerPersonDay)} <span className="text-neutral-500">({num(r.faCi[0], 2)}–{num(r.faCi[1], 2)})</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{pct(r.precision)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-4 grid gap-2 text-secondary text-neutral-700 md:grid-cols-3">
        <li className="rounded-xl bg-neutral-50/80 px-3.5 py-2.5 dark:bg-neutral-900/40">
          <span className="font-semibold">Review-today tier:</span> {f.reviewToday.notifications} notifications ({num(f.reviewToday.perPersonDay)} per person-day), {f.reviewToday.true} during a real event.
        </li>
        <li className="rounded-xl bg-neutral-50/80 px-3.5 py-2.5 dark:bg-neutral-900/40">
          <span className="font-semibold">Truly severe drops caught by the safety rules:</span> raw {f.safetySevere.v1}, confirmed {f.safetySevere.v2}, after clinician review {f.safetySevere.v3}.
        </li>
        <li className="rounded-xl bg-neutral-50/80 px-3.5 py-2.5 dark:bg-neutral-900/40">
          <span className="font-semibold">P088-type events</span> (Scale 2, true low above 83%):{" "}
          {f.p088Type.length === 0
            ? "none in this cohort."
            : f.p088Type.map((e) => `${e.event} (min ${e.trueMin5}%): ${e.after ? "caught" : "missed"}${e.reviewToday ? ", review-today fired" : ", review-today did not fire"}`).join("; ")}
        </li>
      </ul>
    </Card>
  );
}

type ReplayT = {
  people: number;
  personDays: number;
  detected: string;
  recallCi: number[];
  medianDelayH: number;
  unconfirmedPerPersonDay: number;
  precision: number;
  personal: number;
  safetyCaution: number;
  safetyUrgent: number;
  bandNotices: number;
};

/** What caregivers would actually see: the service replayed day by day, every finding kept, as the live job does. */
function Replay() {
  const r = (card as unknown as { replay: ReplayT }).replay;
  const parts = [
    { k: "Personal model", v: r.personal, tone: "bg-primary" },
    { k: "Safety, urgent (confirmed)", v: r.safetyUrgent, tone: "bg-warning" },
    { k: "Safety, caution (unconfirmed)", v: r.safetyCaution, tone: "bg-emergency" },
  ];
  const max = Math.max(...parts.map((p) => p.v));
  return (
    <Card className="border-warning/50">
      <CardHeader
        title="Replayed the way production runs it"
        subtitle={`Same ${r.people} fresh people, the live service run once per day on the data received so far, every finding kept (${r.personDays} worn person-days).`}
        icon={AlertTriangle}
      />
      <div className="grid gap-5 md:grid-cols-[1fr_1.4fr]">
        <div>
          <p className="text-stat tabular-nums text-neutral-900">{r.detected}</p>
          <p className="text-caption text-neutral-600">
            events had a finding (95% CI {pct(r.recallCi[0])}–{pct(r.recallCi[1])}), median {r.medianDelayH} h after onset
          </p>
          <p className="mt-3 text-stat-sm tabular-nums text-emergency">{r.unconfirmedPerPersonDay.toFixed(2)}</p>
          <p className="text-caption text-neutral-600">unconfirmed findings per person-day · precision {pct(r.precision)}</p>
        </div>
        <div className="flex flex-col gap-3">
          {parts.map((p) => (
            <div key={p.k}>
              <div className="mb-1 flex justify-between text-secondary">
                <span className="text-neutral-800">{p.k}</span>
                <span className="tabular-nums text-neutral-600">{p.v.toFixed(3)} / person-day</span>
              </div>
              <div className="h-2.5 rounded-full bg-neutral-200/70">
                <div className={cn("h-full rounded-full", p.tone)} style={{ width: `${Math.max(1.5, (p.v / max) * 100)}%` }} />
              </div>
            </div>
          ))}
          <p className="text-caption text-neutral-500">Band notices: {r.bandNotices.toFixed(2)} per person-day.</p>
        </div>
      </div>
      <p className="mt-4 rounded-xl bg-warning-light/60 px-3.5 py-2.5 text-secondary text-neutral-800">
        The personal model is quiet. Most of the noise comes from the SpO₂ caution tier, which the service reports straight from the raw NEWS2 rules and which the pipeline
        evaluation never counted. The urgent figure has no clinician review step behind it. Nothing reaches anyone in shadow mode, but this is what the card would show. Whether to
        confirm or hide the caution tier is a decision for you and the clinician.
      </p>
    </Card>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl bg-neutral-50/80 px-3.5 py-2.5 dark:bg-neutral-900/40">
      <dt className="text-caption text-neutral-500">{k}</dt>
      <dd className="font-semibold text-neutral-800">{v}</dd>
    </div>
  );
}

/* ----------------------------------------------------------------------------- data health */

function RefreshButton({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { data: r } = await AdminApi.mlRefresh();
          showToast(`Recomputed ${r.summaries} daily summaries and the week of ${r.weekStart}.`, "success");
          onDone();
        } catch (err) {
          showToast(err instanceof ApiClientError ? err.message : "Could not recompute.", "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} aria-hidden="true" />
      Recompute now
    </Button>
  );
}

function DataHealth({ d, onReload }: { d: MlMonitoringOverview; onReload: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-secondary text-neutral-600">
          Detector service:{" "}
          {d.configured ? (
            d.service ? (
              <span className="font-semibold text-success">reachable · {String(d.service.model)} · weights {String(d.service.weightsSha256)}</span>
            ) : (
              <span className="font-semibold text-warning">configured but not answering</span>
            )
          ) : (
            <span className="font-semibold text-neutral-700">not enabled on this backend</span>
          )}
        </p>
        <RefreshButton onDone={onReload} />
      </div>
      {d.bands.length === 0 && (
        <Card className="text-center text-secondary text-neutral-600">No band is assigned to an elder yet. Daily summaries start once one reports firmware ≥ 0.6.0 readings.</Card>
      )}
      {d.bands.map((b) => (
        <BandCard key={b.deviceId} b={b} t={d.thresholds} />
      ))}
      <p className="text-caption text-neutral-500">
        A 15-minute window is rejected when fewer than {d.thresholds.qualityCoverage * 100}% of its minutes reach quality {d.thresholds.quality} (the safety rules&apos; cutoff). Calibration needs{" "}
        {d.thresholds.minStillWindows} still, worn, good-quality windows; we warn if a band has fewer after {d.thresholds.calibrationDays} days.
      </p>
    </div>
  );
}

function BandCard({ b, t }: { b: MlMonitoringOverview["bands"][number]; t: MlMonitoringOverview["thresholds"] }) {
  const days = b.days.slice(-14);
  const still = b.days.reduce((s, x) => s + x.usableStillWindows, 0);
  const last = days[days.length - 1];
  const flags = days.reduce((s, x) => ({ p: s.p + x.personalFlags, s: s.s + x.safetyFindings, n: s.n + x.sensorNotices }), { p: 0, s: 0, n: 0 });
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-light text-primary">
            <Watch className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-card-heading text-neutral-900">{b.elder?.name ?? "Unassigned"}</p>
            <p className="text-caption text-neutral-500">
              {b.deviceIdentifier} · firmware {b.firmwareVersion ?? "unknown"}
              {b.detector && ` · detector ${b.detector.state}, ${timeAgo(b.detector.computedAt)}`}
            </p>
          </div>
        </div>
        {b.warnings.length === 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-success-light px-2.5 py-1 text-caption font-semibold text-success">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> No data warnings
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-warning-light px-2.5 py-1 text-caption font-semibold text-warning">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {b.warnings.length} warning{b.warnings.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {b.warnings.map((w) => (
        <p key={w.code} className="mt-3 flex gap-2 rounded-xl bg-warning-light/60 px-3.5 py-2.5 text-secondary text-neutral-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          {w.message}
        </p>
      ))}

      {days.length === 0 ? (
        <p className="mt-4 text-secondary text-neutral-500">No extended readings in the last 30 days.</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <Fact k="Coverage (latest day)" v={pct(last?.coverage)} />
            <Fact k="Median quality" v={last?.qualityP50 == null ? "–" : `${last.qualityP50} (p10 ${last.qualityP10 ?? "–"})`} />
            <Fact k="Off-wrist" v={pct(last?.offWristShare)} />
            <Fact k="Findings, 14 days" v={`${flags.p} personal · ${flags.s} safety · ${flags.n} band`} />
          </div>
          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-caption text-neutral-500">
              <span>Still windows for calibration</span>
              <span className="tabular-nums">
                {still} / {t.minStillWindows}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-neutral-200/70">
              <div className={cn("h-full rounded-full", still >= t.minStillWindows ? "bg-success" : "bg-primary")} style={{ width: `${Math.min(100, (still / t.minStillWindows) * 100)}%` }} />
            </div>
          </div>
          <DayBars days={days} />
        </>
      )}
    </Card>
  );
}

/** Per day: bar height = coverage, darker part = share passing the quality cutoff. */
function DayBars({ days }: { days: MlMonitoringOverview["bands"][number]["days"] }) {
  return (
    <div className="mt-5">
      <div className="flex h-24 items-end gap-1.5" role="img" aria-label="Daily coverage and share passing the quality cutoff">
        {days.map((x) => {
          const ok = 1 - (x.qualityRejectedShare ?? 0);
          return (
            <div key={x.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${x.day}: ${pct(x.coverage)} coverage, ${pct(ok)} of windows pass quality`}>
              <div className="flex w-full flex-col overflow-hidden rounded-md bg-primary-light" style={{ height: `${Math.max(4, x.coverage * 100)}%` }}>
                <div className="mt-auto w-full bg-primary" style={{ height: `${ok * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-caption text-neutral-500">
        <span>{days[0]?.day}</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <i className="h-2 w-2 rounded-sm bg-primary" /> passes quality
          </span>
          <span className="flex items-center gap-1">
            <i className="h-2 w-2 rounded-sm bg-primary-light" /> worn, rejected
          </span>
        </span>
        <span>{days[days.length - 1]?.day}</span>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------- drift */

function PsiMeter({ label, v, n }: { label: string; v: number | null; n?: number }) {
  const w = v == null ? 0 : Math.min(100, (v / 0.5) * 100);
  const tone = v == null ? "bg-neutral-300" : v > 0.25 ? "bg-emergency" : v > 0.1 ? "bg-warning" : "bg-success";
  return (
    <div>
      <div className="mb-1 flex justify-between text-secondary">
        <span className="font-medium text-neutral-800">{label}</span>
        <span className="tabular-nums text-neutral-600">{v == null ? "no data" : `PSI ${v.toFixed(3)}`}{n != null && n > 0 ? ` · n=${n.toLocaleString()}` : ""}</span>
      </div>
      <div className="relative h-2.5 rounded-full bg-neutral-200/70">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${w}%` }} />
        <span className="absolute inset-y-[-3px] left-[20%] w-px bg-neutral-500/60" aria-hidden="true" />
        <span className="absolute inset-y-[-3px] left-[50%] w-px bg-neutral-500/60" aria-hidden="true" />
      </div>
    </div>
  );
}

function Drift({ reports, onReload }: { reports: MlDriftReport[]; onReload: () => void }) {
  const r = reports[0];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-secondary text-neutral-600">
          Population stability index against the training people (inputs) and the validation people (model outputs). Below 0.10 is stable, 0.10–0.25 a moderate shift, above
          0.25 a major one. Drift is reported, never acted on automatically: nothing retrains itself.
        </p>
        <RefreshButton onDone={onReload} />
      </div>
      {!r ? (
        <Card className="text-center text-secondary text-neutral-600">No drift report yet. The job runs daily once bands report extended readings.</Card>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title={`Week of ${r.weekStart}`} subtitle={`${r.elders} people · ${r.personDays} person-days · computed ${timeAgo(r.computedAt)}`} icon={Activity} />
              <div className="flex flex-col gap-3.5">
                <PsiMeter label="Heart rate" v={r.inputPsi.hr?.psi ?? null} n={r.inputPsi.hr?.n} />
                <PsiMeter label="SpO₂" v={r.inputPsi.spo2?.psi ?? null} n={r.inputPsi.spo2?.n} />
                <PsiMeter label="Movement" v={r.inputPsi.accel?.psi ?? null} n={r.inputPsi.accel?.n} />
                <PsiMeter label="Signal quality" v={r.inputPsi.quality?.psi ?? null} n={r.inputPsi.quality?.n} />
                <PsiMeter label="Model output, HR" v={r.outputPsi.hr} n={r.outputPsi.windows} />
                <PsiMeter label="Model output, SpO₂" v={r.outputPsi.spo2} n={r.outputPsi.windows} />
              </div>
            </Card>
            <Card>
              <CardHeader title="Findings and labels" subtitle="Per person-day of worn band data" icon={Tag} />
              <dl className="grid grid-cols-2 gap-3 text-secondary">
                <Fact k="Personal flags" v={num(r.flagsPerPersonDay.personal)} />
                <Fact k="Safety findings" v={num(r.flagsPerPersonDay.safety)} />
                <Fact k="Band notices" v={num(r.flagsPerPersonDay.sensor)} />
                <Fact k="Labelled events" v={String(r.labelledEvents)} />
                <Fact k="Missed labelled events" v={r.missedEvents == null ? "needs labels" : String(r.missedEvents)} />
                <Fact k="Unconfirmed / person-day" v={r.falseAlertsPerPersonDay == null ? "needs labels" : num(r.falseAlertsPerPersonDay)} />
              </dl>
              <ul className="mt-4 flex flex-col gap-2">
                {r.triggers.length === 0 && (
                  <li className="flex gap-2 text-secondary text-success">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Nothing to review this week.
                  </li>
                )}
                {r.triggers.map((x) => (
                  <li key={x.message} className={cn("flex gap-2 rounded-xl px-3 py-2 text-secondary", x.level === "warning" ? "bg-warning-light/60" : "bg-info-light/60")}>
                    {x.level === "warning" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />}
                    {x.message}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          {reports.length > 1 && (
            <Card padding="compact">
              <table className="w-full text-secondary">
                <thead>
                  <tr className="text-left text-caption uppercase tracking-wide text-neutral-500">
                    <th className="py-1.5">Week</th>
                    <th className="py-1.5 text-right">Person-days</th>
                    <th className="py-1.5 text-right">PSI HR / SpO₂</th>
                    <th className="py-1.5 text-right">Output PSI</th>
                    <th className="py-1.5 text-right">Triggers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200/70">
                  {reports.map((x) => (
                    <tr key={x.weekStart}>
                      <td className="py-2">{x.weekStart}</td>
                      <td className="py-2 text-right tabular-nums">{x.personDays}</td>
                      <td className="py-2 text-right tabular-nums">
                        {num(x.inputPsi.hr?.psi ?? null, 2)} / {num(x.inputPsi.spo2?.psi ?? null, 2)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {num(x.outputPsi.hr, 2)} / {num(x.outputPsi.spo2, 2)}
                      </td>
                      <td className="py-2 text-right tabular-nums">{x.triggers.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------- labels */

const TYPES = [
  ["hypoxemia_sustained", "Low oxygen, sustained", "spo2"],
  ["gradual_spo2_decline", "Oxygen falling over days", "spo2"],
  ["resting_tachycardia", "Fast heart rate at rest", "hr"],
  ["bradycardia", "Slow heart rate", "hr"],
  ["gradual_hr_drift", "Heart rate drifting over days", "hr"],
] as const;

function Labels({ count, onSaved }: { count: number; onSaved: () => void }) {
  const elders = useFetch<AdminElderView[]>(() => AdminApi.elders(), []);
  const { showToast } = useToast();
  const [f, setF] = useState({ elderId: "", type: TYPES[0][0] as string, start: "", end: "", source: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    try {
      const channel = TYPES.find((t) => t[0] === f.type)![2];
      await AdminApi.mlLabel({ ...f, channel, start: new Date(f.start).toISOString(), end: new Date(f.end).toISOString(), notes: f.notes || undefined });
      showToast("Label saved. It is used only to score the shadow log.", "success");
      setF({ ...f, start: "", end: "", notes: "" });
      onSaved();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not save the label.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
      <Card className="leaf-frame">
        <p className="text-overline uppercase text-primary">Pilot ground truth</p>
        <h3 className="mt-1 text-card-heading text-neutral-900">{count} labelled event{count === 1 ? "" : "s"}</h3>
        <p className="mt-2 text-secondary text-neutral-600">
          Record what really happened, confirmed by a clinician or a reference oximeter / ECG. The weekly report then counts missed events and unconfirmed findings. Labels never
          change thresholds or retrain anything. Use the pilot protocol (docs/PILOT_PROTOCOL.md) and never enter names or notes that identify someone.
        </p>
      </Card>
      <Card>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Select
            label="Person"
            value={f.elderId}
            onChange={set("elderId")}
            required
            options={[{ value: "", label: "Choose…" }, ...(elders.data ?? []).map((e) => ({ value: e.elderId, label: e.name }))]}
          />
          <Select label="What happened" value={f.type} onChange={set("type")} options={TYPES.map(([value, label]) => ({ value, label }))} />
          <Input label="Started" type="datetime-local" value={f.start} onChange={set("start")} required />
          <Input label="Ended" type="datetime-local" value={f.end} onChange={set("end")} required />
          <Input label="Confirmed by" placeholder="e.g. reference oximeter, clinic visit" value={f.source} onChange={set("source")} required minLength={2} />
          <Input label="Notes (optional, no names)" value={f.notes} onChange={set("notes")} maxLength={500} />
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy || !f.elderId || !f.start || !f.end || f.source.length < 2}>
              <Tag className="h-4 w-4" aria-hidden="true" />
              Save label
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
