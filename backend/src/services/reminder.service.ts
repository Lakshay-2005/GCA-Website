import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { assertElderAccess } from "./access.service";
import { AuditService } from "./audit.service";
import { NotificationService } from "./notification.service";
import { localDateKey, addDaysToKey, zonedTimeToUtc } from "../utils/timezone";
import type { AuthContext } from "../types/domain";

const MAX_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Parses the time part of a spoken reminder. Supported forms (English):
 *   "in 20 minutes", "in 2 hours", "at 5 pm", "at 17:30", "at 7:15 am"
 * Returns null when no time can be identified — the caller must then say so
 * rather than pretend a reminder was created.
 */
export function parseReminderTime(text: string, now: Date, timeZone: string): Date | null {
  const t = text.toLowerCase();
  const rel = /\bin\s+(\d{1,3})\s*(minute|minutes|min|mins|hour|hours|hr|hrs)\b/.exec(t);
  if (rel) {
    const n = Number(rel[1]);
    const ms = rel[2]!.startsWith("h") ? n * 3600_000 : n * 60_000;
    return n > 0 ? new Date(now.getTime() + ms) : null;
  }
  const abs = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/.exec(t);
  if (abs) {
    let hour = Number(abs[1]);
    const minute = abs[2] ? Number(abs[2]) : 0;
    const meridiem = abs[3]?.replace(/\./g, "");
    if (minute > 59) return null;
    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
      if (meridiem === "pm" && hour !== 12) hour += 12;
      if (meridiem === "am" && hour === 12) hour = 0;
    } else if (hour > 23) return null;
    const hhmm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const today = localDateKey(now, timeZone);
    let due = zonedTimeToUtc(today, hhmm, timeZone);
    if (due.getTime() <= now.getTime()) due = zonedTimeToUtc(addDaysToKey(today, 1), hhmm, timeZone);
    return due;
  }
  return null;
}

/** Extracts what to be reminded about: text after "to"/"about", else a generic label. */
export function reminderSubject(text: string): string {
  const m = /\b(?:to|about)\s+(.+)$/i.exec(text.trim());
  const subject = (m?.[1] ?? "").replace(/\b(in|at)\s+\d.*$/i, "").trim();
  return (subject || "Reminder").slice(0, 200);
}

export const ReminderService = {
  async list(auth: AuthContext, elderId: string) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);
    return prisma.reminder.findMany({
      where: { elderId, OR: [{ status: "PENDING" }, { dueAt: { gte: new Date(Date.now() - 7 * 24 * 3600_000) } }] },
      orderBy: { dueAt: "asc" },
      take: 100,
    });
  },

  async create(auth: AuthContext, elderId: string, input: { text: string; dueAt: Date; source?: "MANUAL" | "VOICE"; id?: string }) {
    await assertElderAccess(auth, elderId, ["SELF", "CAREGIVER"]);
    if (input.id) {
      const existing = await prisma.reminder.findUnique({ where: { id: input.id } });
      if (existing) {
        if (existing.elderId !== elderId || existing.createdByUserId !== auth.userId) throw AppError.forbidden();
        return existing;
      }
    }
    const now = Date.now();
    if (input.dueAt.getTime() <= now) throw AppError.validation("The reminder time must be in the future.");
    if (input.dueAt.getTime() > now + MAX_AHEAD_MS) throw AppError.validation("Reminders can be set up to one year ahead.");
    const reminder = await prisma.reminder.create({
      data: { id: input.id, elderId, createdByUserId: auth.userId, text: input.text.trim().slice(0, 200), dueAt: input.dueAt, source: input.source ?? "MANUAL" },
    });
    await AuditService.record({ actorUserId: auth.userId, action: "reminder.create", resourceType: "Reminder", resourceId: reminder.id });
    return reminder;
  },

  async cancel(auth: AuthContext, reminderId: string) {
    const reminder = await prisma.reminder.findUnique({ where: { id: reminderId } });
    if (!reminder) throw AppError.notFound("Reminder not found.");
    await assertElderAccess(auth, reminder.elderId, ["SELF", "CAREGIVER"]);
    const res = await prisma.reminder.updateMany({ where: { id: reminderId, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (res.count !== 1) throw AppError.conflict("Only pending reminders can be cancelled.");
    return prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } });
  },

  /** Sends due reminders as in-app notifications to the elder. Each is claimed once. */
  async sendDue(now = new Date()) {
    const due = await prisma.reminder.findMany({
      where: { status: "PENDING", dueAt: { lte: now } },
      include: { elder: { select: { userId: true } } },
      take: 200,
    });
    for (const r of due) {
      const claim = await prisma.reminder.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: "SENT", sentAt: now } });
      if (claim.count !== 1) continue;
      await NotificationService.create({ recipientUserId: r.elder.userId, type: "VOICE_REMINDER", title: "Reminder", body: r.text });
    }
    return due.length;
  },
};
