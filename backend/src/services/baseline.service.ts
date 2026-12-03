import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { env } from "../config/env";
import { assertElderAccess, hasConsent } from "./access.service";
import { StatisticalBaselineProvider } from "../integrations/baseline/baseline.engine";
import type { BaselineResult, BaselineWindow } from "../integrations/baseline/baseline.provider";
import type { AuthContext } from "../types/domain";

const CACHE_TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: BaselineResult }>();

interface WindowRow {
  start: Date;
  hr_n: bigint;
  hr_med: number | null;
  sp_n: bigint;
  sp_med: number | null;
}

export const BaselineService = {
  /** Same access rule as vitals: the elder, linked caregivers, and trusted contacts with HEART_RATE consent. */
  async getBaseline(auth: AuthContext, elderId: string): Promise<BaselineResult> {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    if (access.relation === "TRUSTED_CONTACT" && !(await hasConsent(elderId, auth.userId, "HEART_RATE"))) {
      throw AppError.forbidden("Access to this elder's vitals has not been granted.");
    }

    const hit = cache.get(elderId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

    const elder = await prisma.elder.findUnique({ where: { id: elderId }, select: { timezone: true } });
    if (!elder) throw AppError.notFound("Elder not found.");

    const now = new Date();
    const requiredDays = env.BASELINE_REQUIRED_DAYS;
    // One extra day so a baseline of N complete days is not starved by today's partial data.
    const since = new Date(now.getTime() - (requiredDays + 3) * 86_400_000);
    // 15-minute windows aggregated in the database: ~96 rows a day instead of ~4,300 raw readings.
    const rows = await prisma.$queryRaw<WindowRow[]>`
      SELECT date_bin('15 minutes', "recordedAt", TIMESTAMP '2001-01-01') AT TIME ZONE 'UTC' AS start,
             count("heartRate") AS hr_n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY "heartRate") AS hr_med,
             count("spo2") AS sp_n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY "spo2") AS sp_med
      FROM telemetry_readings
      WHERE "elderId" = ${elderId} AND simulated = false AND "recordedAt" >= ${since}
      GROUP BY 1 ORDER BY 1`;
    const windows: BaselineWindow[] = rows.map((r) => ({
      start: r.start,
      hrCount: Number(r.hr_n),
      hrMedian: r.hr_med,
      spo2Count: Number(r.sp_n),
      spo2Median: r.sp_med,
    }));

    const value = await StatisticalBaselineProvider.evaluate({ elderId, timeZone: elder.timezone, now, requiredDays, windows });
    cache.set(elderId, { at: Date.now(), value });
    return value;
  },

  /** Test hook. */
  clearCache() {
    cache.clear();
  },
};
