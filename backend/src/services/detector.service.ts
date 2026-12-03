import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import { utcOffsetMinutes } from "../utils/time";
import { assertElderAccess } from "./access.service";
import { assessRemote, mlConfigured, mlHealthy, type MlAssessRequest, type MlAssessResponse } from "../integrations/ml/ml.client";
import type { AuthContext } from "../types/domain";

/**
 * Personal-baseline detector, SHADOW MODE. The Python service (ml/service) runs the frozen GRU and
 * fixed safety rules on each elder's real band data. Findings are stored and shown to caregivers as
 * "would have flagged". Nothing here creates an Alert or notifies anyone: the thresholds are not
 * clinician-signed and nothing has been validated on real data (docs/ML_BASELINE.md).
 */
const HISTORY_DAYS = 56;
const MIN_ROWS = 30; // below this a request is pointless
/** The clinician-set SpO2 scale is a medical decision, never automatic. Scale 1 until a clinician says otherwise. */
const SPO2_SCALE = 1;

interface MinuteRow {
  ts: bigint;
  recv: bigint;
  hr: number | null;
  spo2: number | null;
  acc: number | null;
  q: number | null;
  off: boolean | null;
}

/** Real (non-simulated) readings from firmware >= 0.6.0, rolled up to the model's 1-minute rows. */
export async function buildRequest(elderId: string, timeZone: string, now = new Date()): Promise<MlAssessRequest | null> {
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000);
  const rows = await prisma.$queryRaw<MinuteRow[]>`
    SELECT floor(extract(epoch FROM "recordedAt") / 60)::bigint * 60 AS ts,
           floor(extract(epoch FROM max("receivedAt")))::bigint AS recv,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY "heartRate") AS hr,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY "spo2") AS spo2,
           avg("accelDynG") AS acc,
           avg("signalQuality") AS q,
           bool_or("offWrist") AS off
    FROM telemetry_readings
    WHERE "elderId" = ${elderId} AND simulated = false AND "accelDynG" IS NOT NULL AND "recordedAt" >= ${since}
    GROUP BY 1 ORDER BY 1`;
  if (rows.length < MIN_ROWS) return null;
  return {
    spo2Scale: SPO2_SCALE,
    utcOffsetMinutes: utcOffsetMinutes(timeZone, now),
    ts: rows.map((r) => Number(r.ts)),
    receivedAt: rows.map((r) => Math.max(Number(r.recv), Number(r.ts))),
    hr: rows.map((r) => r.hr),
    spo2: rows.map((r) => r.spo2),
    accel: rows.map((r) => r.acc),
    quality: rows.map((r) => r.q),
    offWrist: rows.map((r) => Boolean(r.off)),
  };
}

type DetectionInput = { kind: string; channel: string; tier: string; rule: string; firedAt: Date; detail?: object };

export function detectionsFrom(r: Omit<MlAssessResponse, "outputDrift">): DetectionInput[] {
  return [
    ...(r.personal?.flags ?? []).map((f) => ({ kind: "personal", channel: f.channel, tier: "flag", rule: "gru", firedAt: new Date(f.windowEnd), detail: { issuedAt: f.issuedAt, historical: f.historical } })),
    ...r.safety.map((s) => ({ kind: "safety", channel: s.channel, tier: s.tier, rule: s.rule, firedAt: new Date(s.firedAt), detail: { value: s.value } })),
    ...r.sensor.notifications.map((n) => ({ kind: "sensor", channel: "band", tier: "notice", rule: n.kind, firedAt: new Date(n.notifiedAt) })),
  ];
}

export const DetectorService = {
  async runForElder(elderId: string): Promise<"skipped" | "ok" | "error"> {
    const elder = await prisma.elder.findUnique({ where: { id: elderId }, select: { timezone: true } });
    if (!elder) return "skipped";
    const body = await buildRequest(elderId, elder.timezone);
    if (!body) return "skipped";
    const computedAt = new Date();
    try {
      const { outputDrift, ...result } = await assessRemote(body);
      // Score histograms go to a separate column read only by the admin drift job: never to caregivers.
      const drift = outputDrift ? (outputDrift as object) : undefined;
      await prisma.mlAssessment.upsert({
        where: { elderId },
        create: { elderId, state: result.state, computedAt, daysOfData: result.daysOfData, result: result as object, error: null, outputDrift: drift },
        update: { state: result.state, computedAt, daysOfData: result.daysOfData, result: result as object, error: null, outputDrift: drift },
      });
      const found = detectionsFrom(result);
      if (found.length) {
        await prisma.mlDetection.createMany({ data: found.map((d) => ({ elderId, ...d, detail: d.detail ?? undefined })), skipDuplicates: true });
      }
      return "ok";
    } catch (err) {
      logger.warn({ err, elderId }, "Detector run failed");
      await prisma.mlAssessment.upsert({
        where: { elderId },
        create: { elderId, state: "error", computedAt, error: (err as Error).message.slice(0, 200) },
        update: { state: "error", computedAt, error: (err as Error).message.slice(0, 200) },
      });
      return "error";
    }
  },

  /** Elders whose band already reports the extended signals. Everyone else cannot be assessed. */
  async eligibleElders(): Promise<string[]> {
    const rows = await prisma.telemetryReading.findMany({
      where: { simulated: false, accelDynG: { not: null }, recordedAt: { gte: new Date(Date.now() - 3 * 86_400_000) } },
      distinct: ["elderId"],
      select: { elderId: true },
    });
    return rows.map((r) => r.elderId);
  },

  /** Caregivers only: shadow output has not been validated, so it is not shown to elders or trusted contacts. */
  async getForCaregiver(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["CAREGIVER"]);
    const [assessment, detections, extended, lastExtended] = await Promise.all([
      prisma.mlAssessment.findUnique({ where: { elderId } }),
      prisma.mlDetection.findMany({ where: { elderId }, orderBy: { firedAt: "desc" }, take: 30, select: { id: true, kind: true, channel: true, tier: true, rule: true, firedAt: true } }),
      prisma.telemetryReading.count({ where: { elderId, simulated: false, accelDynG: { not: null }, recordedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
      prisma.telemetryReading.findFirst({ where: { elderId, simulated: false, accelDynG: { not: null } }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true } }),
    ]);
    return {
      configured: mlConfigured(),
      shadowMode: true as const,
      band: { extendedReadings7d: extended, lastExtendedAt: lastExtended?.recordedAt ?? null },
      assessment: assessment
        ? { state: assessment.state, computedAt: assessment.computedAt, daysOfData: assessment.daysOfData, error: assessment.error, result: assessment.result }
        : null,
      detections,
    };
  },
};

/** Shown to caregivers when the service cannot be reached. Never "normal": no data is not a good result. */
export const UNAVAILABLE = "Detector service unavailable";

export async function runDetectorOnce() {
  if (!mlConfigured()) return;
  const elders = await DetectorService.eligibleElders();
  if (!elders.length) return;
  if (!(await mlHealthy())) {
    // Safe failure path: log, mark every eligible elder "unavailable", and skip this round.
    logger.warn({ elders: elders.length }, "Detector service unavailable; skipping this run");
    const computedAt = new Date();
    for (const elderId of elders) {
      await prisma.mlAssessment.upsert({
        where: { elderId },
        create: { elderId, state: "unavailable", computedAt, error: UNAVAILABLE },
        update: { state: "unavailable", computedAt, error: UNAVAILABLE },
      });
    }
    return;
  }
  for (const elderId of elders) await DetectorService.runForElder(elderId);
}

