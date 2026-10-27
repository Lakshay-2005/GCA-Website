import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess, hasConsent } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { AlertService } from "./alert.service";
import { emitCareEvent } from "../realtime/socket";
import { addDaysToKey, formatTimeInZone, localDateKey, zonedTimeToUtc } from "../utils/timezone";
import type { AuthContext } from "../types/domain";

export const MISSED_GRACE_MS = 60 * 60 * 1000; // 1 hour past schedule without confirmation => MISSED
export const DUE_WINDOW_MS = 15 * 60 * 1000; // from 15 minutes before the scheduled time => DUE

/**
 * Dose instants for `scheduleTimes` (wall-clock "HH:MM" in the elder's timezone)
 * on the elder's local calendar dates covering `now` (today and tomorrow).
 * Pure, so it can be unit-tested across timezones.
 */
export function scheduledInstants(scheduleTimes: string[], timeZone: string, now = new Date(), days = 2): Date[] {
  const today = localDateKey(now, timeZone);
  const out: Date[] = [];
  for (let d = 0; d < days; d++) {
    const key = addDaysToKey(today, d);
    for (const t of scheduleTimes) out.push(zonedTimeToUtc(key, t, timeZone));
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Materializes today's and tomorrow's dose rows. Idempotent across concurrent
 * callers and instances via the (medicationId, scheduledFor) unique constraint.
 */
export async function ensureDoses(medication: { id: string; scheduleTimes: string[]; createdAt: Date }, timeZone: string, now = new Date()) {
  const instants = scheduledInstants(medication.scheduleTimes, timeZone, now).filter((i) => i.getTime() >= medication.createdAt.getTime() - DUE_WINDOW_MS);
  if (!instants.length) return;
  await prisma.medicationDose.createMany({
    data: instants.map((scheduledFor) => ({ medicationId: medication.id, scheduledFor, status: "UPCOMING" as const })),
    skipDuplicates: true,
  });
}

export async function materializeAllDoses(now = new Date()) {
  const meds = await prisma.medication.findMany({ where: { isActive: true }, include: { elder: { select: { timezone: true } } } });
  for (const m of meds) await ensureDoses(m, m.elder.timezone, now);
}

/**
 * UPCOMING → DUE (sends a reminder) and DUE/UPCOMING → MISSED (raises an alert).
 * Each transition is a conditional update, so overlapping runs or instances
 * send each reminder and raise each missed-dose alert exactly once.
 */
export async function refreshDoseStatuses(now = new Date()) {
  const nowMs = now.getTime();
  const candidates = await prisma.medicationDose.findMany({
    where: { status: { in: ["UPCOMING", "DUE"] }, scheduledFor: { lte: new Date(nowMs + DUE_WINDOW_MS) }, medication: { isActive: true } },
    include: { medication: { include: { elder: { include: { user: true } } } } },
    take: 500,
  });

  for (const dose of candidates) {
    const scheduledMs = dose.scheduledFor.getTime();
    const tz = dose.medication.elder.timezone;
    if (nowMs > scheduledMs + MISSED_GRACE_MS) {
      const claim = await prisma.medicationDose.updateMany({ where: { id: dose.id, status: { in: ["UPCOMING", "DUE"] } }, data: { status: "MISSED" } });
      if (claim.count !== 1) continue;
      // AlertService notifies the caregivers; no separate notification here (avoids double-notifying).
      await AlertService.createAlert({
        elderId: dose.medication.elderId,
        type: "MEDICATION_MISSED",
        severity: "WARNING",
        dedupeKey: `MEDICATION_MISSED:${dose.id}`,
        sensorSnapshot: { medicationId: dose.medication.id, medicationName: dose.medication.name, scheduledFor: dose.scheduledFor.toISOString() },
        timelineNote: `${dose.medication.name} scheduled for ${formatTimeInZone(dose.scheduledFor, tz)} (${tz}) was not confirmed within 1 hour.`,
      });
      emitCareEvent(dose.medication.elderId, "medication.updated", { medicationId: dose.medicationId, doseId: dose.id, status: "MISSED" });
    } else if (dose.status === "DUE" && dose.snoozedUntil && dose.snoozedUntil.getTime() <= nowMs) {
      // Snooze elapsed: clear it (exactly once) and remind again.
      const claim = await prisma.medicationDose.updateMany({ where: { id: dose.id, status: "DUE", snoozedUntil: dose.snoozedUntil }, data: { snoozedUntil: null } });
      if (claim.count !== 1) continue;
      await NotificationService.create({
        recipientUserId: dose.medication.elder.userId,
        type: "MEDICATION_REMINDER",
        title: `Reminder: ${dose.medication.name}`,
        body: `${dose.medication.dosage}, scheduled for ${formatTimeInZone(dose.scheduledFor, tz)} — ${dose.medication.instructions ?? "as instructed"}.`,
      });
      emitCareEvent(dose.medication.elderId, "medication.updated", { medicationId: dose.medicationId, doseId: dose.id, status: "DUE" });
    } else if (dose.status === "UPCOMING" && nowMs >= scheduledMs - DUE_WINDOW_MS) {
      const claim = await prisma.medicationDose.updateMany({ where: { id: dose.id, status: "UPCOMING" }, data: { status: "DUE" } });
      if (claim.count !== 1) continue;
      await NotificationService.create({
        recipientUserId: dose.medication.elder.userId,
        type: "MEDICATION_REMINDER",
        title: `Time for ${dose.medication.name}`,
        body: `${dose.medication.dosage} at ${formatTimeInZone(dose.scheduledFor, tz)} — ${dose.medication.instructions ?? "as instructed"}.`,
      });
      emitCareEvent(dose.medication.elderId, "medication.updated", { medicationId: dose.medicationId, doseId: dose.id, status: "DUE" });
    }
  }
}

async function elderTimezone(elderId: string) {
  const elder = await prisma.elder.findUnique({ where: { id: elderId }, select: { timezone: true } });
  if (!elder) throw AppError.notFound("Elder not found.");
  return elder.timezone;
}

export const MedicationService = {
  async list(auth: AuthContext, elderId: string, options: { includeInactive?: boolean } = {}) {
    const access = await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    if (access.relation === "TRUSTED_CONTACT") await assertConsentOrThrow(elderId, auth.userId);
    const includeInactive = Boolean(options.includeInactive) && access.relation === "CAREGIVER";
    const timezone = await elderTimezone(elderId);

    const active = await prisma.medication.findMany({ where: { elderId, isActive: true } });
    for (const m of active) await ensureDoses(m, timezone);

    const medications = await prisma.medication.findMany({
      where: includeInactive ? { elderId } : { elderId, isActive: true },
      include: { doses: { orderBy: { scheduledFor: "desc" }, take: 10, where: { scheduledFor: { lte: new Date(Date.now() + 36 * 60 * 60 * 1000) } } } },
      orderBy: { createdAt: "asc" },
    });
    return medications.map((m) => ({ ...m, timezone }));
  },

  /** Full dose history + adherence summary for one medication. */
  async history(auth: AuthContext, medicationId: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    const access = await assertElderAccess(auth, medication.elderId, ["SELF", "CAREGIVER", "TRUSTED_CONTACT"]);
    if (access.relation === "TRUSTED_CONTACT") await assertConsentOrThrow(medication.elderId, auth.userId);

    const doses = await prisma.medicationDose.findMany({
      where: { medicationId, scheduledFor: { lte: new Date() } },
      orderBy: { scheduledFor: "desc" },
      take: 200,
    });

    const decided = doses.filter((d) => d.status === "TAKEN" || d.status === "DELAYED" || d.status === "MISSED");
    const takenOrDelayed = decided.filter((d) => d.status === "TAKEN" || d.status === "DELAYED").length;
    const adherenceRate = decided.length > 0 ? Math.round((takenOrDelayed / decided.length) * 100) : null;

    return {
      medication: { ...medication, timezone: await elderTimezone(medication.elderId) },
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
    const scheduleTimes = [...new Set(input.scheduleTimes)].sort();
    const medication = await prisma.medication.create({
      data: { elderId, name: input.name, dosage: input.dosage, instructions: input.instructions, scheduleTimes, createdByUserId: auth.userId },
    });
    await ensureDoses(medication, await elderTimezone(elderId));
    await AuditService.record({ actorUserId: auth.userId, action: "medication.create", resourceType: "Medication", resourceId: medication.id });
    emitCareEvent(elderId, "medication.updated", { medicationId: medication.id });
    return medication;
  },

  async update(
    auth: AuthContext,
    medicationId: string,
    input: { name?: string; dosage?: string; instructions?: string; scheduleTimes?: string[]; isActive?: boolean },
  ) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["CAREGIVER"]);

    const scheduleTimes = input.scheduleTimes ? [...new Set(input.scheduleTimes)].sort() : undefined;
    const updated = await prisma.medication.update({ where: { id: medicationId }, data: { ...input, scheduleTimes } });

    if (scheduleTimes || input.isActive === false) {
      // Future unconfirmed doses from the old schedule no longer apply; history is kept.
      await prisma.medicationDose.deleteMany({ where: { medicationId, status: "UPCOMING", scheduledFor: { gt: new Date() } } });
    }
    if (updated.isActive) await ensureDoses(updated, await elderTimezone(updated.elderId));

    await AuditService.record({ actorUserId: auth.userId, action: "medication.update", resourceType: "Medication", resourceId: medicationId, metadata: { fields: Object.keys(input) } });
    emitCareEvent(medication.elderId, "medication.updated", { medicationId });
    return updated;
  },

  async remove(auth: AuthContext, medicationId: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["CAREGIVER"]);

    await prisma.medication.update({ where: { id: medicationId }, data: { isActive: false } });
    await prisma.medicationDose.deleteMany({ where: { medicationId, status: "UPCOMING", scheduledFor: { gt: new Date() } } });
    await AuditService.record({ actorUserId: auth.userId, action: "medication.remove", resourceType: "Medication", resourceId: medicationId });
    emitCareEvent(medication.elderId, "medication.updated", { medicationId });
  },

  /**
   * Records that a dose was actually taken. The dose must belong to the
   * medication in the URL (and therefore to that elder), must not be in the
   * future beyond the DUE window, and can be confirmed only once — the update
   * is conditional on the dose still being unconfirmed.
   */
  /** Loads a dose of this medication that is open and inside the DUE window (shared by skip/snooze). */
  async openDueDose(auth: AuthContext, medicationId: string, doseId: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["SELF", "CAREGIVER"]);
    if (!medication.isActive) throw AppError.conflict("This medication is disabled.");
    const dose = await prisma.medicationDose.findFirst({ where: { id: doseId, medicationId } });
    if (!dose) throw AppError.notFound("That dose does not belong to this medication.");
    if (dose.scheduledFor.getTime() > Date.now() + DUE_WINDOW_MS) throw AppError.conflict("This dose is not due yet.");
    if (dose.status !== "UPCOMING" && dose.status !== "DUE") throw AppError.conflict("This dose has already been recorded.");
    return { medication, dose };
  },

  /** Records a deliberate skip. Skipped doses never become MISSED, so no alert is raised. */
  async skip(auth: AuthContext, medicationId: string, doseId: string) {
    const { medication, dose } = await this.openDueDose(auth, medicationId, doseId);
    const now = new Date();
    const claim = await prisma.medicationDose.updateMany({
      where: { id: dose.id, status: { in: ["UPCOMING", "DUE"] } },
      data: { status: "SKIPPED", confirmedAt: now, confirmedByUserId: auth.userId, snoozedUntil: null },
    });
    if (claim.count !== 1) throw AppError.conflict("This dose has already been recorded.");
    await AuditService.record({ actorUserId: auth.userId, action: "medication.skip", resourceType: "MedicationDose", resourceId: dose.id, metadata: { medicationId } });
    emitCareEvent(medication.elderId, "medication.updated", { medicationId, doseId: dose.id, status: "SKIPPED" });
    return prisma.medicationDose.findUniqueOrThrow({ where: { id: dose.id } });
  },

  /**
   * Holds the reminder for `minutes` and sends it again afterwards. The missed-dose
   * deadline does not move, so a snooze can never postpone the caregiver alert.
   */
  async snooze(auth: AuthContext, medicationId: string, doseId: string, minutes: number) {
    const { medication, dose } = await this.openDueDose(auth, medicationId, doseId);
    const missedAt = dose.scheduledFor.getTime() + MISSED_GRACE_MS;
    const until = new Date(Math.min(Date.now() + minutes * 60_000, missedAt));
    if (until.getTime() <= Date.now()) throw AppError.conflict("It is too late to snooze this dose.");
    const claim = await prisma.medicationDose.updateMany({ where: { id: dose.id, status: { in: ["UPCOMING", "DUE"] } }, data: { status: "DUE", snoozedUntil: until } });
    if (claim.count !== 1) throw AppError.conflict("This dose has already been recorded.");
    await AuditService.record({ actorUserId: auth.userId, action: "medication.snooze", resourceType: "MedicationDose", resourceId: dose.id, metadata: { medicationId, minutes } });
    emitCareEvent(medication.elderId, "medication.updated", { medicationId, doseId: dose.id, status: "DUE" });
    return prisma.medicationDose.findUniqueOrThrow({ where: { id: dose.id } });
  },

  async confirm(auth: AuthContext, medicationId: string, doseId?: string) {
    const medication = await prisma.medication.findUnique({ where: { id: medicationId } });
    if (!medication) throw AppError.notFound("Medication not found.");
    await assertElderAccess(auth, medication.elderId, ["SELF", "CAREGIVER"]);
    if (!medication.isActive) throw AppError.conflict("This medication is disabled.");

    const now = new Date();
    const latestConfirmable = new Date(now.getTime() + DUE_WINDOW_MS);

    const dose = doseId
      ? await prisma.medicationDose.findFirst({ where: { id: doseId, medicationId } })
      : await prisma.medicationDose.findFirst({
          where: { medicationId, status: { in: ["DUE", "UPCOMING", "MISSED"] }, scheduledFor: { lte: latestConfirmable } },
          orderBy: { scheduledFor: "desc" },
        });

    if (!dose) throw AppError.notFound(doseId ? "That dose does not belong to this medication." : "No dose is due to confirm.");
    if (dose.scheduledFor > latestConfirmable) throw AppError.conflict("This dose is not due yet.");
    if (dose.status === "TAKEN" || dose.status === "DELAYED") throw AppError.conflict("This dose has already been confirmed.");

    const isDelayed = now.getTime() > dose.scheduledFor.getTime() + DUE_WINDOW_MS;
    const claim = await prisma.medicationDose.updateMany({
      where: { id: dose.id, medicationId, status: { in: ["UPCOMING", "DUE", "MISSED"] } },
      data: { status: isDelayed ? "DELAYED" : "TAKEN", confirmedAt: now, confirmedByUserId: auth.userId, snoozedUntil: null },
    });
    if (claim.count !== 1) throw AppError.conflict("This dose has already been confirmed.");

    await AuditService.record({ actorUserId: auth.userId, action: "medication.confirm", resourceType: "MedicationDose", resourceId: dose.id, metadata: { medicationId } });
    emitCareEvent(medication.elderId, "medication.updated", { medicationId, doseId: dose.id, status: isDelayed ? "DELAYED" : "TAKEN" });
    return prisma.medicationDose.findUniqueOrThrow({ where: { id: dose.id } });
  },
};

async function assertConsentOrThrow(elderId: string, granteeUserId: string) {
  if (!(await hasConsent(elderId, granteeUserId, "MEDICATION"))) {
    throw AppError.forbidden("Access to medication information has not been granted.");
  }
}
