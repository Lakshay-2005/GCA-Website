import { prisma } from "../db/prisma";
import { emitToUser } from "../realtime/socket";
import { formatTimeInZone, localDateKey } from "../utils/timezone";
import { inQuietHours, nextOccurrence, stableId } from "../services/sage.schedule";
import { startIntervalJob } from "./runner";
import { sageConfig } from "../integrations/sage/sage.config";

/** Database transactions couple the schedule claim and inbox insert across worker instances. */
export async function sendSageScheduled(now = new Date()) {
  const routines = await prisma.sageRoutine.findMany({ where: { enabled: true, nextDueAt: { lte: now }, elder: { user: { status: "ACTIVE", deletedAt: null } } }, include: { elder: { select: { userId: true } } }, take: 200 });
  for (const routine of routines) {
    const nextDueAt = nextOccurrence(routine.time, routine.daysOfWeek, routine.timezone, now);
    const notification = await prisma.$transaction(async tx => {
      const claim = await tx.sageRoutine.updateMany({ where: { id: routine.id, enabled: true, nextDueAt: routine.nextDueAt }, data: { nextDueAt } });
      if (!claim.count) return null;
      const late = now.getTime() - routine.nextDueAt.getTime() > 5 * 60000;
      return tx.notification.create({ data: {
        id: stableId(`routine:${routine.id}:${routine.nextDueAt.toISOString()}`), recipientUserId: routine.elder.userId,
        type: "VOICE_REMINDER", severity: "INFORMATIONAL", channel: "IN_APP", status: "CREATED",
        title: late ? "Earlier reminder (delivered late)" : "Reminder", body: routine.text,
      } });
    });
    if (notification) emitToUser(routine.elder.userId, "notification.created", notification);
  }

  // Invitations only; never open a microphone or infer an emergency from silence.
  let cursor: string | undefined;
  for (;;) {
    const preferences = await prisma.sagePreference.findMany({
      where: { mode: "SCHEDULED", elder: { user: { status: "ACTIVE", deletedAt: null } } },
      include: { elder: { select: { userId: true, timezone: true } } }, orderBy: { elderId: "asc" },
      take: 100, ...(cursor ? { cursor: { elderId: cursor }, skip: 1 } : {}),
    });
    for (const p of preferences) {
      const time = formatTimeInZone(now, p.elder.timezone);
      if (inQuietHours(time, p.quietStart, p.quietEnd) || !p.checkInTimes.includes(time)) continue;
      const id = stableId(`checkin:${p.elderId}:${localDateKey(now, p.elder.timezone)}:${time}`);
      // createMany(skipDuplicates) is an atomic insert; only its winner emits.
      const hi = p.language === "HI";
      const note = { id, recipientUserId: p.elder.userId, type: "VOICE_REMINDER" as const, title: hi ? "वॉइस असिस्टेंट से बात करें" : "A check-in from your voice assistant", body: hi ? "नमस्ते। क्या अभी थोड़ी बात करना चाहेंगे? जब चाहें Talk खोलें।" : "Hello. Would you like a little conversation? Open Talk whenever you feel like it.", status: "CREATED" as const };
      const claim = await prisma.notification.createMany({ data: [note], skipDuplicates: true });
      if (claim.count) emitToUser(p.elder.userId, "notification.created", { ...note, createdAt: now.toISOString() });
    }
    if (preferences.length < 100) break;
    cursor = preferences.at(-1)!.elderId;
  }
}

export function startSageJob() {
  if (sageConfig.SAGE_ENABLED !== "true") return;
  const jobs = [
    startIntervalJob("sageSchedules", 20000, () => sendSageScheduled()),
    startIntervalJob("sageRetention", 5 * 60000, async () => {
      await prisma.sageSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await prisma.sageUsage.deleteMany({ where: { day: { lt: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) } } });
    }),
  ];
  for (const job of jobs) void job.tick();
  return jobs;
}
