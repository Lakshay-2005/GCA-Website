import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent, type ElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import type { AuthContext } from "../types/domain";
import type { ConsentCategory, ReportType } from "@prisma/client";

export const REPORT_TYPES: ReportType[] = ["HEART_RATE_TREND", "SPO2_TREND", "FALL_EVENT_HISTORY", "ALERT_HISTORY", "MEDICATION_ADHERENCE", "DEVICE_CONNECTIVITY"];

/**
 * Trusted-contact visibility by information level: alert/fall/connectivity
 * history is always visible to an active trusted contact; vitals trends and
 * medication adherence require the matching consent. One function decides it
 * for list, detail and generation, so they cannot disagree.
 */
const CONSENT_GATED: Partial<Record<ReportType, ConsentCategory>> = {
  HEART_RATE_TREND: "HEART_RATE",
  SPO2_TREND: "HEART_RATE",
  MEDICATION_ADHERENCE: "MEDICATION",
};

export async function allowedReportTypes(auth: AuthContext, access: ElderAccess): Promise<ReportType[]> {
  if (access.relation === "SELF" || access.relation === "CAREGIVER") return REPORT_TYPES;
  if (access.relation !== "TRUSTED_CONTACT") return [];
  const checks = await Promise.all(
    REPORT_TYPES.map(async (type) => {
      const category = CONSENT_GATED[type];
      return category ? hasConsent(access.elderId, auth.userId, category) : true;
    }),
  );
  return REPORT_TYPES.filter((_, i) => checks[i]);
}

const MAX_PERIOD_MS = 92 * 24 * 60 * 60 * 1000;
const MAX_POINTS = 2000;

function countBy<T>(items: T[], key: (item: T) => string) {
  return items.reduce<Record<string, number>>((acc, item) => {
    const k = key(item);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
}

/** Builds report data. Alert events are summarized (no sensor snapshots) so reports never leak vitals. */
async function buildReportData(elderId: string, type: ReportType, periodStart: Date, periodEnd: Date) {
  const period = { gte: periodStart, lte: periodEnd };
  switch (type) {
    case "HEART_RATE_TREND":
    case "SPO2_TREND": {
      const key = type === "HEART_RATE_TREND" ? "heartRate" : "spo2";
      const readings = await prisma.telemetryReading.findMany({
        where: { elderId, recordedAt: period },
        orderBy: { recordedAt: "asc" },
        select: { recordedAt: true, heartRate: true, spo2: true, simulated: true },
        take: 20_000,
      });
      const values = readings.map((r) => r[key]).filter((v): v is number => v !== null);
      // Downsample evenly so the stored report stays bounded.
      const stride = Math.max(1, Math.ceil(readings.length / MAX_POINTS));
      return {
        points: readings.filter((_, i) => i % stride === 0).map((r) => ({ timestamp: r.recordedAt, value: r[key] })),
        sampleCount: values.length,
        average: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
        min: values.length ? Math.min(...values) : null,
        max: values.length ? Math.max(...values) : null,
        includesSimulatedData: readings.some((r) => r.simulated),
        empty: values.length === 0,
      };
    }
    case "FALL_EVENT_HISTORY":
    case "ALERT_HISTORY": {
      const alerts = await prisma.alert.findMany({
        where: { elderId, detectedAt: period, ...(type === "FALL_EVENT_HISTORY" ? { type: "FALL" } : {}) },
        orderBy: { detectedAt: "desc" },
        take: 500,
        select: { id: true, type: true, severity: true, status: true, detectedAt: true, acknowledgedAt: true, resolvedAt: true },
      });
      return {
        count: alerts.length,
        bySeverity: countBy(alerts, (a) => a.severity),
        byStatus: countBy(alerts, (a) => a.status),
        events: alerts,
        empty: alerts.length === 0,
      };
    }
    case "MEDICATION_ADHERENCE": {
      const doses = await prisma.medicationDose.findMany({
        where: { medication: { elderId }, scheduledFor: { gte: periodStart, lte: new Date(Math.min(periodEnd.getTime(), Date.now())) } },
        include: { medication: { select: { id: true, name: true, dosage: true } } },
        orderBy: { scheduledFor: "desc" },
        take: 2000,
      });
      // A skipped dose counts against adherence the same as a missed one, but raises no alert.
      const decided = doses.filter((d) => ["TAKEN", "DELAYED", "MISSED", "SKIPPED"].includes(d.status));
      const taken = decided.filter((d) => d.status === "TAKEN" || d.status === "DELAYED").length;
      return {
        total: doses.length,
        byStatus: countBy(doses, (d) => d.status),
        adherenceRate: decided.length ? Math.round((taken / decided.length) * 100) : null,
        doses: doses.map((d) => ({ id: d.id, scheduledFor: d.scheduledFor, status: d.status, confirmedAt: d.confirmedAt, medication: d.medication })),
        empty: doses.length === 0,
      };
    }
    case "DEVICE_CONNECTIVITY": {
      const [readings, simulated, issues] = await Promise.all([
        prisma.telemetryReading.count({ where: { elderId, recordedAt: period } }),
        prisma.telemetryReading.count({ where: { elderId, recordedAt: period, simulated: true } }),
        prisma.alert.count({ where: { elderId, type: { in: ["DEVICE_OFFLINE", "TELEMETRY_STALE"] }, detectedAt: period } }),
      ]);
      return { telemetryReadingCount: readings, simulatedReadingCount: simulated, connectivityIssueCount: issues, empty: readings === 0 && issues === 0 };
    }
  }
}

function reportSummary(r: { id: string; elderId: string; type: ReportType; periodStart: Date; periodEnd: Date; createdAt: Date; updatedAt: Date; generatedByUserId: string | null }) {
  return { id: r.id, elderId: r.elderId, type: r.type, periodStart: r.periodStart, periodEnd: r.periodEnd, createdAt: r.createdAt, updatedAt: r.updatedAt, generatedByUserId: r.generatedByUserId };
}

export const ReportService = {
  /** Lists stored reports the viewer may open. Pure read: never creates records. */
  async list(auth: AuthContext, elderId: string, params: { type?: ReportType; page: number; limit: number }) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    const types = await allowedReportTypes(auth, access);
    const filtered = params.type ? types.filter((t) => t === params.type) : types;
    const where = { elderId, type: { in: filtered } };
    const [items, total] = await Promise.all([
      prisma.report.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        select: { id: true, elderId: true, type: true, periodStart: true, periodEnd: true, createdAt: true, updatedAt: true, generatedByUserId: true },
      }),
      prisma.report.count({ where }),
    ]);
    return { items: items.map(reportSummary), total, availableTypes: types };
  },

  async get(auth: AuthContext, reportId: string) {
    const report = await prisma.report.findUnique({ where: { id: reportId } });
    if (!report) throw AppError.notFound("Report not found.");
    const access = await assertElderAccess(auth, report.elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    const types = await allowedReportTypes(auth, access);
    if (!types.includes(report.type)) throw AppError.forbidden("Access to this report has not been granted by the elder.");
    return report;
  },

  /**
   * Explicit generation. Idempotent for the same (elder, type, period): the
   * period is aligned to whole minutes and the row is upserted, so repeated
   * clicks refresh one report instead of creating duplicates.
   */
  async generate(auth: AuthContext, elderId: string, input: { type: ReportType; from?: Date; to?: Date }) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    const types = await allowedReportTypes(auth, access);
    if (!types.includes(input.type)) throw AppError.forbidden("Access to this report type has not been granted by the elder.");

    const minute = 60_000;
    const periodEnd = new Date(Math.floor((input.to ?? new Date()).getTime() / minute) * minute);
    const periodStart = new Date(Math.floor((input.from ?? new Date(periodEnd.getTime() - 7 * 24 * 3600_000)).getTime() / minute) * minute);
    if (periodStart >= periodEnd) throw AppError.validation("The report start must be before its end.");
    if (periodEnd.getTime() - periodStart.getTime() > MAX_PERIOD_MS) throw AppError.validation("Reports can cover at most 92 days.");

    const data = await buildReportData(elderId, input.type, periodStart, periodEnd);
    const report = await prisma.report.upsert({
      where: { elderId_type_periodStart_periodEnd: { elderId, type: input.type, periodStart, periodEnd } },
      update: { data: data as never, generatedByUserId: auth.userId },
      create: { elderId, type: input.type, periodStart, periodEnd, data: data as never, generatedByUserId: auth.userId },
    });
    await AuditService.record({ actorUserId: auth.userId, action: "report.generate", resourceType: "Report", resourceId: report.id, metadata: { type: input.type } });
    return report;
  },
};
