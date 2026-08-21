import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent } from "./access.service";
import type { AuthContext } from "../types/domain";
import type { ReportType } from "@prisma/client";

/**
 * Report generation (docs/07 §4.14, docs/13 §26).
 * Reports summarize application/telemetry data already governed by consent —
 * they never introduce new data categories beyond what the requester may see.
 */
async function generateReport(elderId: string, type: ReportType, periodStart: Date, periodEnd: Date, generatedByUserId?: string) {
  let data: Record<string, unknown> = {};

  switch (type) {
    case "HEART_RATE_TREND":
    case "SPO2_TREND": {
      const readings = await prisma.telemetryReading.findMany({
        where: { elderId, recordedAt: { gte: periodStart, lte: periodEnd } },
        orderBy: { recordedAt: "asc" },
      });
      const key = type === "HEART_RATE_TREND" ? "heartRate" : "spo2";
      const values = readings.map((r) => r[key]).filter((v): v is number => v !== null);
      data = {
        points: readings.map((r) => ({ timestamp: r.recordedAt, value: r[key] })),
        average: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
        min: values.length ? Math.min(...values) : null,
        max: values.length ? Math.max(...values) : null,
      };
      break;
    }
    case "FALL_EVENT_HISTORY": {
      const falls = await prisma.alert.findMany({ where: { elderId, type: "FALL", detectedAt: { gte: periodStart, lte: periodEnd } } });
      data = { count: falls.length, events: falls };
      break;
    }
    case "ALERT_HISTORY": {
      const alerts = await prisma.alert.findMany({ where: { elderId, detectedAt: { gte: periodStart, lte: periodEnd } }, orderBy: { detectedAt: "desc" } });
      data = { count: alerts.length, bySeverity: countBy(alerts, "severity"), events: alerts };
      break;
    }
    case "MEDICATION_ADHERENCE": {
      const doses = await prisma.medicationDose.findMany({
        where: { medication: { elderId }, scheduledFor: { gte: periodStart, lte: periodEnd } },
        include: { medication: true },
      });
      data = { total: doses.length, byStatus: countBy(doses, "status"), doses };
      break;
    }
    case "DEVICE_CONNECTIVITY": {
      const readings = await prisma.telemetryReading.count({ where: { elderId, recordedAt: { gte: periodStart, lte: periodEnd } } });
      const offlineAlerts = await prisma.alert.count({ where: { elderId, type: { in: ["DEVICE_OFFLINE", "TELEMETRY_STALE"] }, detectedAt: { gte: periodStart, lte: periodEnd } } });
      data = { telemetryReadingCount: readings, connectivityIssueCount: offlineAlerts };
      break;
    }
  }

  return prisma.report.create({ data: { elderId, type, periodStart, periodEnd, data: data as never, generatedByUserId } });
}

function countBy<T extends Record<string, unknown>>(items: T[], key: keyof T) {
  return items.reduce<Record<string, number>>((acc, item) => {
    const k = String(item[key]);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
}

const REPORT_TYPES: ReportType[] = ["HEART_RATE_TREND", "SPO2_TREND", "FALL_EVENT_HISTORY", "ALERT_HISTORY", "MEDICATION_ADHERENCE", "DEVICE_CONNECTIVITY"];

/**
 * Trusted Contact report visibility follows the information classification
 * levels (docs/04 §4), not an all-or-nothing gate:
 *  - Level 1/2 (emergency + recent alert history) is always visible.
 *  - Level 3 clinical data (vitals trends, medication adherence) requires
 *    the corresponding consent category.
 */
const ALWAYS_VISIBLE_TO_TRUSTED_CONTACT: ReportType[] = ["ALERT_HISTORY", "FALL_EVENT_HISTORY", "DEVICE_CONNECTIVITY"];
const CONSENT_GATED_REPORT_TYPES: Partial<Record<ReportType, "HEART_RATE" | "MEDICATION">> = {
  HEART_RATE_TREND: "HEART_RATE",
  SPO2_TREND: "HEART_RATE",
  MEDICATION_ADHERENCE: "MEDICATION",
};

export const ReportService = {
  async list(auth: AuthContext, elderId: string, params: { from?: Date; to?: Date }) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);

    let types: ReportType[] = REPORT_TYPES;
    if (access.relation === "TRUSTED_CONTACT") {
      const consentChecks = await Promise.all(
        REPORT_TYPES.map(async (type) => {
          const requiredCategory = CONSENT_GATED_REPORT_TYPES[type];
          if (!requiredCategory) return ALWAYS_VISIBLE_TO_TRUSTED_CONTACT.includes(type);
          return hasConsent(elderId, auth.userId, requiredCategory);
        }),
      );
      types = REPORT_TYPES.filter((_, i) => consentChecks[i]);
    }

    const periodEnd = params.to ?? new Date();
    const periodStart = params.from ?? new Date(periodEnd.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Generate current-period reports on demand for the requested window (kept lightweight for MVP).
    const reports = await Promise.all(types.map((type) => generateReport(elderId, type, periodStart, periodEnd, auth.userId)));
    return reports;
  },

  async get(auth: AuthContext, reportId: string) {
    const report = await prisma.report.findUnique({ where: { id: reportId } });
    if (!report) throw AppError.notFound("Report not found.");
    await assertElderAccess(auth, report.elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    return report;
  },
};
