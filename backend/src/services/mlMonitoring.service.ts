import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import { utcOffsetMinutes } from "../utils/time";
import { mlConfigured, mlVersion } from "../integrations/ml/ml.client";
import reference from "../integrations/ml/reference-distribution.json";

/**
 * Live monitoring of the shadow detector (ml/ml_pipeline/PIPELINE.md step 16). Admin-only.
 * - Daily per-band data health: coverage, quality, off-wrist, share the safety quality cutoff rejects,
 *   still windows usable for calibration, findings per kind.
 * - Weekly drift: PSI of inputs (vs. the training people) and of model outputs (vs. the validation
 *   people), findings per person-day, and missed / unconfirmed findings once pilot labels exist.
 * It only reports. Nothing is retrained, retuned or switched on automatically.
 */

// Same cut-offs as the pipeline: safety q_min 80 with 70 % coverage, still < 0.015 g, 120 windows per context.
export const Q_MIN = 80;
export const Q_NEED = 0.7;
export const STILL_G = 0.015;
export const MIN_STILL_WINDOWS = 120;
export const CALIBRATION_DAYS = 14;
export const REJECT_WARN = 0.5;
const GRACE_MS = 2 * 3600_000;

export interface Minute {
  t: number; // epoch seconds, start of minute
  q: number | null;
  acc: number | null;
  off: boolean;
}

export interface DaySummary {
  minutesWithData: number;
  coverage: number;
  qualityP10: number | null;
  qualityP50: number | null;
  qualityP90: number | null;
  offWristShare: number | null;
  windows: number;
  qualityRejectedShare: number | null;
  usableStillWindows: number;
}

function quantile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Math.round((sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo)) * 10) / 10;
}

/** One local day of 1-minute rows -> data-health numbers. Pure, for tests. */
export function summariseDay(minutes: Minute[]): DaySummary {
  const q = minutes.filter((m) => !m.off && m.q != null).map((m) => m.q!).sort((a, b) => a - b);
  const win = new Map<number, Minute[]>();
  for (const m of minutes) {
    const k = Math.floor(m.t / 900);
    (win.get(k) ?? win.set(k, []).get(k)!).push(m);
  }
  let rejected = 0;
  let usableStill = 0;
  for (const rows of win.values()) {
    const worn = rows.filter((r) => !r.off);
    const good = worn.filter((r) => r.q != null && r.q >= Q_MIN).length;
    const ok = good >= Q_NEED * 15;
    if (!ok) rejected++;
    const acc = worn.map((r) => r.acc).filter((a): a is number => a != null);
    const still = acc.length > 0 && acc.reduce((s, a) => s + a, 0) / acc.length < STILL_G;
    if (ok && still && worn.length * 2 > rows.length) usableStill++;
  }
  return {
    minutesWithData: minutes.length,
    coverage: Math.round((minutes.length / 1440) * 1000) / 1000,
    qualityP10: quantile(q, 0.1),
    qualityP50: quantile(q, 0.5),
    qualityP90: quantile(q, 0.9),
    offWristShare: minutes.length ? Math.round((minutes.filter((m) => m.off).length / minutes.length) * 1000) / 1000 : null,
    windows: win.size,
    qualityRejectedShare: win.size ? Math.round((rejected / win.size) * 1000) / 1000 : null,
    usableStillWindows: usableStill,
  };
}

/** Population stability index; < 0.1 stable, 0.1-0.25 moderate shift, > 0.25 major shift. */
export function psi(expected: number[], actual: number[]): number | null {
  const n = actual.reduce((s, x) => s + x, 0);
  if (!n || expected.length !== actual.length) return null;
  const eps = 1e-4;
  let s = 0;
  for (let i = 0; i < expected.length; i++) {
    const e = Math.max(expected[i]!, eps);
    const a = Math.max(actual[i]! / n, eps);
    s += (a - e) * Math.log(a / e);
  }
  return Math.round(s * 1000) / 1000;
}

export function histogram(values: number[], edges: number[]): number[] {
  const c = new Array(edges.length - 1).fill(0) as number[];
  for (const v of values) {
    let i = edges.findIndex((e, k) => k > 0 && v < e) - 1;
    if (i < 0) i = v >= edges[edges.length - 1]! ? edges.length - 2 : 0;
    c[i]!++;
  }
  return c;
}

export type Warning = { level: "warning"; code: "quality_rejected" | "too_few_still_windows"; message: string };

/** Data-health warnings for one band from its daily summaries (oldest first). Pure, for tests. */
export function deviceWarnings(days: Pick<DaySummary, "windows" | "qualityRejectedShare" | "usableStillWindows" | "minutesWithData">[]): Warning[] {
  const out: Warning[] = [];
  const recent = days.slice(-7);
  const win = recent.reduce((s, d) => s + d.windows, 0);
  const rej = recent.reduce((s, d) => s + (d.qualityRejectedShare ?? 0) * d.windows, 0);
  if (win >= 96 && rej / win > REJECT_WARN) {
    out.push({ level: "warning", code: "quality_rejected", message: `${Math.round((rej / win) * 100)} % of 15-minute windows in the last 7 days failed the quality cutoff (q ≥ ${Q_MIN} in ${Q_NEED * 100} % of minutes). Check band fit.` });
  }
  const daysWithData = days.filter((d) => d.minutesWithData >= 60).length;
  const still = days.reduce((s, d) => s + d.usableStillWindows, 0);
  if (daysWithData >= CALIBRATION_DAYS && still < MIN_STILL_WINDOWS) {
    out.push({ level: "warning", code: "too_few_still_windows", message: `Only ${still} usable still windows after ${daysWithData} days (calibration needs ${MIN_STILL_WINDOWS}). The personal model cannot learn this person's resting baseline.` });
  }
  return out;
}

function localDay(t: Date, offsetMin: number): string {
  return new Date(t.getTime() + offsetMin * 60_000).toISOString().slice(0, 10);
}

async function minutesFor(elderId: string, from: Date, to: Date): Promise<Minute[]> {
  const rows = await prisma.$queryRaw<{ t: bigint; q: number | null; acc: number | null; off: boolean | null }[]>`
    SELECT floor(extract(epoch FROM "recordedAt") / 60)::bigint * 60 AS t,
           avg("signalQuality") AS q, avg("accelDynG") AS acc, bool_or("offWrist") AS off
    FROM telemetry_readings
    WHERE "elderId" = ${elderId} AND simulated = false AND "accelDynG" IS NOT NULL
      AND "recordedAt" >= ${from} AND "recordedAt" < ${to}
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ t: Number(r.t), q: r.q == null ? null : Number(r.q), acc: r.acc == null ? null : Number(r.acc), off: Boolean(r.off) }));
}

/** Recompute today's and yesterday's summary (elder's local calendar day) for every assigned band. Idempotent. */
export async function runDailySummaries(now = new Date()) {
  const devices = await prisma.device.findMany({ where: { elderId: { not: null } }, select: { id: true, elderId: true, elder: { select: { timezone: true } } } });
  let written = 0;
  for (const d of devices) {
    const elderId = d.elderId!;
    const off = utcOffsetMinutes(d.elder?.timezone ?? "UTC", now);
    for (const back of [1, 0]) {
      const day = localDay(new Date(now.getTime() - back * 86_400_000), off);
      const start = new Date(Date.parse(`${day}T00:00:00Z`) - off * 60_000);
      const end = new Date(start.getTime() + 86_400_000);
      const minutes = await minutesFor(elderId, start, end);
      if (!minutes.length) continue;
      const s = summariseDay(minutes);
      const counts = await prisma.mlDetection.groupBy({ by: ["kind"], where: { elderId, firedAt: { gte: start, lt: end } }, _count: true });
      const n = (k: string) => counts.find((c) => c.kind === k)?._count ?? 0;
      const data = { ...s, sensorNotices: n("sensor"), personalFlags: n("personal"), safetyFindings: n("safety"), computedAt: now };
      await prisma.deviceDailySummary.upsert({
        where: { deviceId_day: { deviceId: d.id, day } },
        create: { deviceId: d.id, elderId, day, ...data },
        update: data,
      });
      written++;
    }
  }
  return written;
}

function mondayOf(t: Date): string {
  const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

type Ref = { edges: number[]; p: number[] };
const REF_IN = reference.inputs as Record<"hr" | "spo2" | "accel" | "quality", Ref>;
const REF_OUT = reference.outputs as Record<"hr" | "spo2", Ref>;

/**
 * Drift report for the 7 days ending at `now`, stored under that week's Monday (re-running overwrites it).
 * Reports only: no retraining, no threshold change. Labels are pilot ground truth (MlEventLabel).
 */
export async function runWeeklyDrift(now = new Date()) {
  const from = new Date(now.getTime() - 7 * 86_400_000);
  const vals = await prisma.$queryRaw<{ hr: number | null; spo2: number | null; acc: number | null; q: number | null }[]>`
    SELECT "heartRate" AS hr, "spo2" AS spo2, "accelDynG" AS acc, "signalQuality" AS q
    FROM telemetry_readings
    WHERE simulated = false AND "accelDynG" IS NOT NULL AND coalesce("offWrist", false) = false AND "recordedAt" >= ${from}`;
  const pick = (k: "hr" | "spo2" | "acc" | "q") => vals.map((v) => v[k]).filter((x): x is number => x != null).map(Number);
  const inputs = { hr: pick("hr"), spo2: pick("spo2"), accel: pick("acc"), quality: pick("q") };
  const inputPsi = Object.fromEntries(
    (Object.keys(inputs) as (keyof typeof inputs)[]).map((k) => [k, { psi: psi(REF_IN[k].p, histogram(inputs[k], REF_IN[k].edges)), n: inputs[k].length }]),
  );

  const assessments = await prisma.mlAssessment.findMany({ where: { computedAt: { gte: from } }, select: { outputDrift: true } });
  const outSum = { hr: new Array(10).fill(0) as number[], spo2: new Array(10).fill(0) as number[], windows: 0 };
  for (const a of assessments) {
    const o = a.outputDrift as { hr?: number[]; spo2?: number[]; windows?: number } | null;
    if (!o?.hr || !o.spo2) continue;
    o.hr.forEach((c, i) => (outSum.hr[i]! += c));
    o.spo2.forEach((c, i) => (outSum.spo2[i]! += c));
    outSum.windows += o.windows ?? 0;
  }
  const outputPsi = { hr: psi(REF_OUT.hr.p, outSum.hr), spo2: psi(REF_OUT.spo2.p, outSum.spo2), windows: outSum.windows };

  const summaries = await prisma.deviceDailySummary.findMany({ where: { day: { gte: from.toISOString().slice(0, 10) } }, select: { elderId: true, minutesWithData: true } });
  const personDays = Math.round(summaries.reduce((s, d) => s + d.minutesWithData / 1440, 0) * 100) / 100;
  const elders = new Set(summaries.map((s) => s.elderId)).size;
  const det = await prisma.mlDetection.findMany({ where: { firedAt: { gte: from, lt: now } }, select: { elderId: true, kind: true, channel: true, firedAt: true } });
  const per = (k: string) => (personDays ? Math.round((det.filter((d) => d.kind === k).length / personDays) * 1000) / 1000 : null);
  const flagsPerPersonDay = { personal: per("personal"), safety: per("safety"), sensor: per("sensor") };

  // Labels: missed = a labelled event with no personal/safety finding on its channel from start to end + 2 h.
  const labels = await prisma.mlEventLabel.findMany({ where: { end: { gte: from }, start: { lt: now } } });
  let missedEvents: number | null = null;
  let falseAlertsPerPersonDay: number | null = null;
  if (labels.length) {
    const clinical = det.filter((d) => d.kind !== "sensor");
    const hit = (l: (typeof labels)[number], d: (typeof clinical)[number]) =>
      d.elderId === l.elderId && d.channel === l.channel && d.firedAt >= l.start && d.firedAt.getTime() <= l.end.getTime() + GRACE_MS;
    missedEvents = labels.filter((l) => !clinical.some((d) => hit(l, d))).length;
    const labelled = new Set(labels.map((l) => l.elderId));
    const pd = summaries.filter((s) => labelled.has(s.elderId)).reduce((s, d) => s + d.minutesWithData / 1440, 0);
    const fa = clinical.filter((d) => labelled.has(d.elderId) && !labels.some((l) => hit(l, d))).length;
    falseAlertsPerPersonDay = pd ? Math.round((fa / pd) * 1000) / 1000 : null;
  }

  const triggers: { level: "info" | "warning"; message: string }[] = [];
  const grade = (name: string, v: number | null) => {
    if (v == null) return;
    if (v > 0.25) triggers.push({ level: "warning", message: `${name}: major shift (PSI ${v}). Review before trusting findings; do not retrain automatically.` });
    else if (v > 0.1) triggers.push({ level: "info", message: `${name}: moderate shift (PSI ${v}).` });
  };
  for (const [k, v] of Object.entries(inputPsi)) grade(`Input ${k}`, v.psi);
  grade("Model output (HR)", outputPsi.hr);
  grade("Model output (SpO2)", outputPsi.spo2);
  if (missedEvents) triggers.push({ level: "warning", message: `${missedEvents} labelled event(s) had no finding.` });
  if (!vals.length) triggers.push({ level: "info", message: "No band data with the extended signals this week." });

  const weekStart = mondayOf(now);
  const data = { computedAt: now, elders, personDays, inputPsi, outputPsi, flagsPerPersonDay, labelledEvents: labels.length, missedEvents, falseAlertsPerPersonDay, triggers };
  await prisma.mlDriftReport.upsert({ where: { weekStart }, create: { weekStart, ...data }, update: data });
  logger.info({ weekStart, elders, personDays, triggers: triggers.length }, "Detector drift report written");
  return { weekStart, ...data };
}

export const MlMonitoringService = {
  async overview() {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const [devices, summaries, reports, labels, assessments, version] = await Promise.all([
      prisma.device.findMany({ where: { elderId: { not: null } }, select: { id: true, deviceIdentifier: true, firmwareVersion: true, elder: { select: { id: true, user: { select: { name: true } } } } } }),
      prisma.deviceDailySummary.findMany({ where: { day: { gte: since } }, orderBy: { day: "asc" } }),
      prisma.mlDriftReport.findMany({ orderBy: { weekStart: "desc" }, take: 8 }),
      prisma.mlEventLabel.count(),
      prisma.mlAssessment.findMany({ select: { elderId: true, state: true, computedAt: true, daysOfData: true } }),
      mlVersion(),
    ]);
    const bands = devices.map((d) => {
      const days = summaries.filter((s) => s.deviceId === d.id);
      const a = assessments.find((x) => x.elderId === d.elder?.id);
      return {
        deviceId: d.id,
        deviceIdentifier: d.deviceIdentifier,
        firmwareVersion: d.firmwareVersion,
        elder: d.elder ? { id: d.elder.id, name: d.elder.user.name } : null,
        detector: a ? { state: a.state, computedAt: a.computedAt, daysOfData: a.daysOfData } : null,
        days: days.map(({ id: _id, deviceId: _d, elderId: _e, ...rest }) => rest),
        warnings: deviceWarnings(days),
      };
    });
    return {
      configured: mlConfigured(),
      service: version,
      thresholds: { quality: Q_MIN, qualityCoverage: Q_NEED, rejectWarn: REJECT_WARN, minStillWindows: MIN_STILL_WINDOWS, calibrationDays: CALIBRATION_DAYS },
      reference: { source: reference.source },
      bands,
      driftReports: reports,
      labels,
    };
  },

  async refresh() {
    const summaries = await runDailySummaries();
    const drift = await runWeeklyDrift();
    return { summaries, weekStart: drift.weekStart };
  },

  async addLabel(createdById: string, input: { elderId: string; type: string; channel: "hr" | "spo2"; start: Date; end: Date; source: string; notes?: string }) {
    return prisma.mlEventLabel.create({ data: { ...input, createdById } });
  },
};
