import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { AlertService } from "./alert.service";
import type { AuthContext } from "../types/domain";

const MISSED_GRACE_MS = 60 * 60 * 1000; // 1 hour past schedule without confirmation => MISSED
const DUE_WINDOW_MS = 15 * 60 * 1000; // within 15 minutes of scheduled time => DUE

function scheduleTimeToday(time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return date;
}

/** Materializes today's dose rows for a medication if they do not already exist. */
async function ensureTodayDoses(medicationId: string, scheduleTimes: string[]) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const existing = await prisma.medicationDose.findMany({
    where: { medicationId, scheduledFor: { gte: startOfDay, lte: endOfDay } },
  });
  const existingTimes = new Set(existing.map((d) => `${d.scheduledFor.getHours()}:${d.scheduledFor.getMinutes()}`));

  const toCreate = scheduleTimes
    .filter((t) => {
      const [h, m] = t.split(":").map(Number);
      return !existingTimes.has(`${h}:${m}`);
    })
    .map((t) => ({ medicationId, scheduledFor: scheduleTimeToday(t), status: "UPCOMING" as const }));

  if (toCreate.length > 0) {
    await prisma.medicationDose.createMany({ data: toCreate });
  }
}

/** Updates dose statuses based on current time (UPCOMING -> DUE -> MISSED) and sends reminders/missed alerts. */
export async function refreshDoseStatuses() {
  const now = Date.now();
  const candidates = await prisma.medicationDose.findMany({
    where: { status: { in: ["UPCOMING", "DUE"] } },
    include: { medication: { include: { elder: { include: { user: true } } } } },
  });

  for (const dose of candidates) {
    const scheduledMs = dose.scheduledFor.getTime();
    if (dose.status === "UPCOMING" && now >= scheduledMs - DUE_WINDOW_MS && now <= scheduledMs + MISSED_GRACE_MS) {
      await prisma.medicationDose.update({ where: { id: dose.id }, data: { status: "DUE" } });
      await NotificationService.create({
        recipientUserId: dose.medication.elder.userId,
        type: "MEDICATION_REMINDER",
        title: `Time for ${dose.medication.name}`,
        body: `${dose.medication.dosage} — ${dose.medication.instructions ?? "as instructed"}.`,
      });
    } else if (now > scheduledMs + MISSED_GRACE_MS) {
      await prisma.medicationDose.update({ where: { id: dose.id }, data: { status: "MISSED" } });

      await AlertService.createAlert({
        elderId: dose.medication.elderId,
        type: "MEDICATION_MISSED",
        severity: "WARNING",
        dedupeKey: `MEDICATION_MISSED:${dose.id}`,
        sensorSnapshot: { medicationId: dose.medication.id, medicationName: dose.medication.name, scheduledFor: dose.scheduledFor.toISOString() },
      });

      const caregivers = await prisma.caregiverRelationship.findMany({ where: { elderId: dose.medication.elderId, status: "ACTIVE" } });
      for (const rel of caregivers) {
        await NotificationService.create({
          recipientUserId: rel.caregiverId,
          type: "MEDICATION_MISSED",
          severity: "WARNING",
          title: `Missed medication — ${dose.medication.elder.user.name}`,
          body: `${dose.medication.name} scheduled for ${dose.scheduledFor.toLocaleTimeString()} was not confirmed.`,
        });
      }
    }
  }
}

export const MedicationService = {
  async list(auth: AuthContext, elderId: string, options: { includeInactive?: boolean } = {}) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    if (access.relation === "TRUSTED_CONTACT") {
      await assertConsentOrThrow(elderId, auth.userId);
    }
    // Only caregivers ever need to see disabled medications (to re-enable them); elders/trusted contacts always see active only.
    const includeInactive = Boolean(options.includeInactive) && access.relation === "CAREGIVER";
    const where = includeInactive ? { elderId } : { elderId, isActive: true };

    const activeMedications = await prisma.medication.findMany({ where: { elderId, isActive: true } });
    for (const m of activeMedications) await ensureTodayDoses(m.id, m.scheduleTimes);

    return prisma.medication.findMany({
      where,
      include: { doses: { orderBy: { scheduledFor: "desc" }, take: 10 } },
      orderBy: { createdAt: "asc" },
    });
  },

  /** Full dose history + adherence summary for one medication (docs/13 §21). */
  async history(auth: AuthContext, medicationId: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    const access = await assertElderAccess(auth, medication.elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    if (access.relation === "TRUSTED_CONTACT") {
      await assertConsentOrThrow(medication.elderId, auth.userId);
    }

    const doses = await prisma.medicationDose.findMany({
      where: { medicationId },
      orderBy: { scheduledFor: "desc" },
      take: 200,
    });

    const decided = doses.filter((d) => d.status === "TAKEN" || d.status === "DELAYED" || d.status === "MISSED");
    const takenOrDelayed = decided.filter((d) => d.status === "TAKEN" || d.status === "DELAYED").length;
    const adherenceRate = decided.length > 0 ? Math.round((takenOrDelayed / decided.length) * 100) : null;

    return {
      medication,
      doses,
      adherence: {
        adherenceRate,
        totalDoses: decided.length,
        taken: doses.filter((d) => d.status === "TAKEN").length,
        delayed: doses.filter((d) => d.status === "DELAYED").length,
        missed: doses.filter((d) => d.status === "MISSED").length,
      },
    };
  },

  async create(auth: AuthContext, elderId: string, input: { name: string; dosage: string; instructions?: string; scheduleTimes: string[] }) {
    await assertElderAccess(auth, elderId, ["CAREGIVER"]);
    const medication = await prisma.medication.create({
      data: { elderId, name: input.name, dosage: input.dosage, instructions: input.instructions, scheduleTimes: input.scheduleTimes, createdByUserId: auth.userId },
    });
    await AuditService.record({ actorUserId: auth.userId, action: "medication.create", resourceType: "Medication", resourceId: medication.id });
    return medication;
  },

  async update(auth: AuthContext, medicationId: string, input: Record<string, unknown>) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["CAREGIVER"]);

    const updated = await prisma.medication.update({ where: { id: medicationId }, data: input });
    await AuditService.record({ actorUserId: auth.userId, action: "medication.update", resourceType: "Medication", resourceId: medicationId });
    return updated;
  },

  async remove(auth: AuthContext, medicationId: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["CAREGIVER"]);

    await prisma.medication.update({ where: { id: medicationId }, data: { isActive: false } });
    await AuditService.record({ actorUserId: auth.userId, action: "medication.remove", resourceType: "Medication", resourceId: medicationId });
  },

  async confirm(auth: AuthContext, medicationId: string, doseId?: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["SELF", "CAREGIVER"]);

    const dose = doseId
      ? await prisma.medicationDose.findUnique({ where: { id: doseId } })
      : await prisma.medicationDose.findFirst({
          where: { medicationId, status: { in: ["DUE", "UPCOMING", "MISSED"] } },
          orderBy: { scheduledFor: "desc" },
        });

    if (!dose) throw AppError.notFound("No pending dose found to confirm.");

    const isDelayed = Date.now() > dose.scheduledFor.getTime() + DUE_WINDOW_MS;
    const updated = await prisma.medicationDose.update({
      where: { id: dose.id },
      data: { status: isDelayed ? "DELAYED" : "TAKEN", confirmedAt: new Date(), confirmedByUserId: auth.userId },
    });

    await AuditService.record({ actorUserId: auth.userId, action: "medication.confirm", resourceType: "MedicationDose", resourceId: dose.id });
    return updated;
  },
};

async function assertConsentOrThrow(elderId: string, granteeUserId: string) {
  const granted = await hasConsent(elderId, granteeUserId, "MEDICATION");
  if (!granted) throw AppError.forbidden("Access to medication information has not been granted.");
}
