import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import type { AuthContext } from "../types/domain";
import { sageConfig, requireSageConfig } from "../integrations/sage/sage.config";
import { planSchema, planTurn, synthesise, transcribeWav, validateWav, type ChatEntry, type SagePlan } from "../integrations/sage/sage.providers";
import { sagePreferencesSchema, type SagePreferencesInput } from "../validators/sage.schema";
import { formatTimeInZone, localDateKey } from "../utils/timezone";
import { localInstant, nextOccurrence, stableId } from "./sage.schedule";
import { TelemetryService } from "./telemetry.service";
import { MedicationService } from "./medication.service";
import { ReminderService } from "./reminder.service";
import { NotificationService } from "./notification.service";
import { AlertService } from "./alert.service";
import { AuditService } from "./audit.service";

const pendingSchema = z.object({ id: z.string().uuid(), expiresAt: z.number(), plan: planSchema, label: z.string() });
export type SageResult = { text: string; language: "EN" | "HI"; pending?: { id: string; label: string }; changed: boolean; resetContext?: boolean };
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const historySchema = z.array(z.object({ role: z.enum(["user", "model"]), parts: z.array(z.object({ text: z.string() })) }));
const YES = /^(yes|yes please|confirm|okay|ok|हाँ|हां|जी हाँ|जी हां|ठीक है|haan|han|ji haan)[.!।\s]*$/i;
const NO = /^(no|cancel|no thanks|नहीं|नही|रद्द|नहीं धन्यवाद|nahi|nahin)[.!।\s]*$/i;

function enabled() {
  try { requireSageConfig(); } catch { throw AppError.serviceUnavailable("The voice assistant is not configured yet. Please use the existing controls."); }
}
export async function ownElder(auth: AuthContext) {
  if (auth.role !== "ELDER") throw AppError.forbidden("This voice session is for the elder's own account.");
  const elder = await prisma.elder.findUnique({ where: { userId: auth.userId } });
  if (!elder) throw AppError.notFound("Elder profile not found.");
  return elder;
}

async function chargeSpeech(elderId: string, kind: "sttSeconds" | "ttsCharacters" | "turnCount", amount: number) {
  const day = new Date().toISOString().slice(0, 10);
  const id = `${elderId}:${day}`;
  const cap = kind === "sttSeconds" ? 1200 : kind === "turnCount" ? sageConfig.SAGE_DAILY_TURN_LIMIT : 20000;
  const ok = await prisma.$transaction(async tx => {
    await tx.sageUsage.upsert({ where: { id }, create: { id, elderId, day }, update: {} });
    return tx.sageUsage.updateMany({ where: { id, [kind]: { lte: cap - amount } }, data: { [kind]: { increment: amount } } });
  });
  if (!ok.count) throw AppError.rateLimited("Today's voice allowance has been reached. You can still use the website controls.");
}

async function sessionFor(auth: AuthContext, id: string) {
  const elder = await ownElder(auth);
  const session = await prisma.sageSession.findFirst({ where: { id, elderId: elder.id, expiresAt: { gt: new Date() } } });
  if (!session) throw AppError.notFound("This voice session has ended. Start a new conversation.");
  return { elder, session };
}

export const SageService = {
  async preferences(auth: AuthContext) {
    const elder = await ownElder(auth);
    const preferences = await prisma.sagePreference.upsert({ where: { elderId: elder.id }, create: { elderId: elder.id }, update: {} });
    return { ...preferences, configured: sageConfig.SAGE_ENABLED === "true" && Boolean(sageConfig.SMALLEST_API_KEY && sageConfig.GEMINI_API_KEY), timezone: elder.timezone };
  },

  async savePreferences(auth: AuthContext, raw: SagePreferencesInput) {
    const elder = await ownElder(auth);
    if (await prisma.sageSession.count({ where: { elderId: elder.id, busyUntil: { gt: new Date() } } })) throw AppError.conflict("Please wait for the current request before changing preferences.");
    const input = sagePreferencesSchema.parse(raw);
    const preferences = await prisma.sagePreference.upsert({
      where: { elderId: elder.id },
      create: { elderId: elder.id, ...input },
      update: { ...input, ...(!input.memoryEnabled ? { memories: [] } : {}) },
    });
    // Old conversational context must not survive a language/mode/privacy change.
    await prisma.sageSession.deleteMany({ where: { elderId: elder.id, OR: [{ busyUntil: null }, { busyUntil: { lt: new Date() } }] } });
    return { ...preferences, timezone: elder.timezone };
  },

  async clearMemory(auth: AuthContext) {
    const elder = await ownElder(auth);
    await prisma.sagePreference.updateMany({ where: { elderId: elder.id }, data: { memories: [], memoryEnabled: false } });
    await prisma.sageSession.deleteMany({ where: { elderId: elder.id } });
    return { cleared: true };
  },

  async start(auth: AuthContext) {
    enabled();
    const elder = await ownElder(auth);
    // At most three live sessions, including another device/tab.
    if (await prisma.sageSession.count({ where: { elderId: elder.id, expiresAt: { gt: new Date() } } }) >= 3) {
      throw AppError.conflict("Please end an existing conversation first, or wait for it to expire.");
    }
    return prisma.sageSession.create({ data: { elderId: elder.id, expiresAt: new Date(Date.now() + 30 * 60000) }, select: { id: true, expiresAt: true } });
  },

  async end(auth: AuthContext, id: string) {
    const elder = await ownElder(auth);
    await prisma.sageSession.deleteMany({ where: { id, elderId: elder.id } });
    return { ended: true };
  },

  async transcribe(auth: AuthContext, audio: unknown) {
    enabled(); validateWav(audio);
    const elder = await ownElder(auth);
    await chargeSpeech(elder.id, "sttSeconds", Math.ceil((audio.length - 44) / 32000));
    // "hi" (Pulse) transcribes Hindi, English and mixed speech; "en" garbles Hindi.
    return { text: await transcribeWav(audio, "HI") };
  },

  async speech(auth: AuthContext, sessionId: string, requestId: string) {
    enabled();
    const { elder } = await sessionFor(auth, sessionId);
    const turn = await prisma.sageTurn.findUnique({ where: { sessionId_requestId: { sessionId, requestId } } });
    if (!turn || turn.status !== "DONE" || !turn.result) throw AppError.notFound("Spoken response not found.");
    const result = turn.result as unknown as SageResult;
    const claimed = await prisma.sageTurn.updateMany({ where: { id: turn.id, audioRequests: { lt: 2 } }, data: { audioRequests: { increment: 1 } } });
    if (!claimed.count) throw AppError.rateLimited("Please replay the downloaded response, or start another turn.");
    await chargeSpeech(elder.id, "ttsCharacters", result.text.length);
    const pref = await this.preferences(auth);
    return synthesise(result.text, "HI", pref.speechRate); // "hi" voice speaks Indian English and Hindi
  },

  async notificationSpeech(auth: AuthContext, id: string) {
    enabled(); const elder = await ownElder(auth);
    const note = await prisma.notification.findFirst({ where: { id, recipientUserId: auth.userId, type: { in: ["VOICE_REMINDER", "MEDICATION_REMINDER"] }, createdAt: { gte: new Date(Date.now() - 3600000) } } });
    if (!note) throw AppError.notFound("Recent reminder not found.");
    const pref = await this.preferences(auth);
    const text = note.body.slice(0, 900);
    await chargeSpeech(elder.id, "ttsCharacters", text.length);
    return synthesise(text, "HI", pref.speechRate);
  },

  async routines(auth: AuthContext) {
    const elder = await ownElder(auth);
    return prisma.sageRoutine.findMany({ where: { elderId: elder.id, enabled: true }, orderBy: { nextDueAt: "asc" }, take: 100 });
  },
  async cancelRoutine(auth: AuthContext, id: string) {
    const elder = await ownElder(auth);
    const result = await prisma.sageRoutine.updateMany({ where: { id, elderId: elder.id, enabled: true }, data: { enabled: false } });
    if (!result.count) throw AppError.notFound("Active routine not found.");
    return { cancelled: true };
  },

  /** Spoken reply audio for a finished turn, or null if speech fails (the text is still shown). */
  async speechBase64(auth: AuthContext, sessionId: string, requestId: string): Promise<string | null> {
    try { return (await this.speech(auth, sessionId, requestId)).toString("base64"); } catch { return null; }
  },

  /**
   * Reply audio split by sentence and synthesised in parallel, so the first
   * sentence can start playing while the rest is still being generated.
   */
  async speechChunks(auth: AuthContext, sessionId: string, requestId: string): Promise<Promise<Buffer | null>[]> {
    try {
      const { elder } = await sessionFor(auth, sessionId);
      const turn = await prisma.sageTurn.findUnique({ where: { sessionId_requestId: { sessionId, requestId } } });
      if (!turn || turn.status !== "DONE" || !turn.result) return [];
      const result = turn.result as unknown as SageResult;
      const claimed = await prisma.sageTurn.updateMany({ where: { id: turn.id, audioRequests: { lt: 2 } }, data: { audioRequests: { increment: 1 } } });
      if (!claimed.count) return [];
      await chargeSpeech(elder.id, "ttsCharacters", result.text.length);
      const pref = await this.preferences(auth);
      return splitSentences(result.text).map(part => synthesise(part, "HI", pref.speechRate).catch(() => null));
    } catch { return []; }
  },

  /** Start reading the elder's records early (e.g. while speech is transcribed). */
  prefetchRecords(auth: AuthContext) {
    const records = ownElder(auth).then(elder => careRecords(auth, elder)); records.catch(() => {});
    return records;
  },

  /** One round trip for talk mode: recording in, transcript + reply + reply audio out. */
  async voiceTurn(auth: AuthContext, sessionId: string, requestId: string, audio: unknown) {
    // Read the elder's records while speech is being transcribed.
    const records = careRecords(auth, await ownElder(auth)); records.catch(() => {});
    const { text } = await this.transcribe(auth, audio);
    const reply = await this.turn(auth, { sessionId, requestId, text }, records);
    return { transcript: text, reply, audio: await this.speechBase64(auth, sessionId, requestId) };
  },

  async turn(auth: AuthContext, input: { sessionId: string; requestId: string; text: string; confirm?: { actionId: string; confirmed: boolean } }, prefetched?: Promise<Awaited<ReturnType<typeof careRecords>>>, marks?: Record<string, number>): Promise<SageResult> {
    enabled();
    const t0 = Date.now(); const mark = (k: string) => { if (marks) marks[k] = Date.now() - t0; };
    const { elder, session: initialSession } = await sessionFor(auth, input.sessionId);
    mark("session");
    const records = prefetched ?? careRecords(auth, elder); records.catch(() => {});
    let session = initialSession;
    const previous = await prisma.sageTurn.findUnique({ where: { sessionId_requestId: { sessionId: session.id, requestId: input.requestId } } });
    if (previous?.status === "DONE") return previous.result as unknown as SageResult;
    if (previous) throw AppError.conflict("This request is already being handled or failed. Check the screen before trying a new request.");
    const lock = await prisma.sageSession.updateMany({ where: { id: session.id, OR: [{ busyUntil: null }, { busyUntil: { lt: new Date() } }] }, data: { busyUntil: new Date(Date.now() + 90000) } });
    if (!lock.count) throw AppError.conflict("The voice assistant is finishing your previous request. Please wait.");
    let turnId: string | undefined;
    try {
      // Re-read under the lock; another turn may have completed while we acquired it.
      session = await prisma.sageSession.findUniqueOrThrow({ where: { id: session.id } });
      await chargeSpeech(elder.id, "turnCount", 1);
      turnId = (await prisma.sageTurn.create({ data: { sessionId: session.id, requestId: input.requestId } })).id;
      const pref = await this.preferences(auth);
      mark("prepared");
      const history = historySchema.catch([]).parse(session.history) as ChatEntry[];
      const pending = pendingSchema.safeParse(session.pendingAction);
      let nextPending: unknown = null;
      let result: SageResult;
      if (input.confirm || (pending.success && (YES.test(input.text.trim()) || NO.test(input.text.trim())))) {
        if (!pending.success || pending.data.expiresAt < Date.now() || (input.confirm && input.confirm.actionId !== pending.data.id)) throw AppError.conflict("That confirmation has expired. Please ask again.");
        const accepted = input.confirm?.confirmed ?? YES.test(input.text.trim());
        result = accepted ? await executeWrite(auth, elder, pending.data.plan, pending.data.id, pref.language) : { text: pref.language === "HI" ? "ठीक है, मैंने वह अनुरोध रद्द कर दिया।" : "Okay, I cancelled that request.", language: pref.language, changed: false };
      } else {
        const recordsReady = await records; mark("records");
        const plan = await planTurn([...history.slice(-12), { role: "user", parts: [{ text: input.text }] }], {
          records: recordsReady,
          language: pref.language, mode: pref.mode, memoryEnabled: pref.memoryEnabled,
          approvedMemories: pref.memoryEnabled ? pref.memories : [], timezone: elder.timezone,
          localDate: localDateKey(new Date(), elder.timezone), localTime: formatTimeInZone(new Date(), elder.timezone),
          pendingAction: pending.success ? pending.data.label : null,
        });
        mark("model");
        const outcome = await dispatch(auth, elder, plan, pref);
        mark("action");
        result = outcome.result;
        nextPending = outcome.pending ?? null;
      }
      const language = result.language;
      const nextHistory: ChatEntry[] = [...(result.resetContext ? [] : history.slice(-10)), { role: "user", parts: [{ text: input.text }] }, { role: "model", parts: [{ text: result.text }] }];
      // Atomic result + pending-action consumption: a replay uses the saved result.
      await prisma.$transaction([
        prisma.sageSession.update({ where: { id: session.id }, data: { history: json(nextHistory), pendingAction: nextPending ? json(nextPending) : Prisma.DbNull, busyUntil: null } }),
        prisma.sageTurn.update({ where: { id: turnId }, data: { status: "DONE", result: json({ ...result, language }) } }),
      ]);
      return result;
    } catch (error) {
      if (turnId) await prisma.sageTurn.updateMany({ where: { id: turnId }, data: { status: "FAILED" } });
      if (error instanceof AppError) throw error;
      // Network timeouts and malformed provider payloads should produce a useful,
      // non-success response without exposing SDK errors or conversation content.
      throw AppError.serviceUnavailable("The voice assistant could not complete that request. Check reminders or alerts before repeating an action.");
    } finally {
      await prisma.sageSession.updateMany({ where: { id: session.id }, data: { busyUntil: null } });
    }
  },
};

type Elder = Awaited<ReturnType<typeof ownElder>>;

/** Sentences of at least ~30 characters (short ones merge forward), at most 4 parts. */
export function splitSentences(text: string): string[] {
  const raw = text.split(/(?<=[.!?।])\s+/).map(x => x.trim()).filter(Boolean);
  const parts: string[] = [];
  for (const sentence of raw) {
    const last = parts.at(-1);
    if (last !== undefined && (last.length < 30 || parts.length >= 4)) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  // A long first sentence is cut at a comma so its audio comes back sooner.
  const first = parts[0];
  if (first && first.length > 70) {
    const comma = first.indexOf(", ", 20);
    if (comma > 0 && comma < first.length - 20) parts.splice(0, 1, first.slice(0, comma + 1), first.slice(comma + 2));
  }
  return parts.length ? parts : [text];
}

/**
 * The elder's own records, read through the same permission-checked services the
 * website uses, so answers are grounded in real data. Each part fails soft.
 */
async function careRecords(auth: AuthContext, elder: Elder) {
  const tz = elder.timezone;
  const when = (d: Date | string | null | undefined) => d ? new Date(d).toLocaleString("en-IN", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }) : null;
  const soft = <T>(p: Promise<T>) => p.catch(() => null);
  const [user, vitals, alerts, meds, reminders] = await Promise.all([
    soft(prisma.user.findUnique({ where: { id: auth.userId }, select: { name: true } })),
    soft(TelemetryService.getLatestVitals(auth, elder.id)),
    soft(prisma.alert.findMany({ where: { elderId: elder.id, detectedAt: { gte: new Date(Date.now() - 7 * 86400000) } }, orderBy: { detectedAt: "desc" }, take: 10,
      select: { type: true, severity: true, status: true, detectedAt: true, acknowledgedAt: true, resolvedAt: true, falsePositiveReason: true } })),
    soft(MedicationService.list(auth, elder.id)),
    soft(ReminderService.list(auth, elder.id)),
  ]);
  const now = Date.now();
  return {
    name: user?.name ?? null,
    age: elder.dateOfBirth ? Math.floor((now - elder.dateOfBirth.getTime()) / (365.25 * 86400000)) : null,
    latestVitals: vitals ? { heartRate: vitals.heartRate, spo2: vitals.spo2, recordedAt: when(vitals.timestamp), freshness: vitals.freshness, simulated: vitals.simulated } : null,
    alertsLast7Days: alerts?.map(a => ({ type: a.type, severity: a.severity, status: a.status, at: when(a.detectedAt), acknowledged: Boolean(a.acknowledgedAt), resolved: Boolean(a.resolvedAt), falseAlarm: Boolean(a.falsePositiveReason) })) ?? null,
    medicines: meds?.slice(0, 10).map(m => {
      const next = m.doses.filter(d => ["DUE", "UPCOMING"].includes(d.status)).sort((a, b) => +new Date(a.scheduledFor) - +new Date(b.scheduledFor))[0];
      const missed = m.doses.filter(d => d.status === "MISSED").length;
      return { name: m.name, nextDose: when(next?.scheduledFor), missedRecently: missed };
    }) ?? null,
    upcomingReminders: reminders?.filter(r => r.status === "PENDING").slice(0, 5).map(r => ({ text: r.text, at: when(r.dueAt) })) ?? null,
  };
}
type Preferences = Awaited<ReturnType<typeof SageService.preferences>>;

async function dispatch(auth: AuthContext, elder: Elder, plan: SagePlan, pref: Preferences): Promise<{ result: SageResult; pending?: z.infer<typeof pendingSchema> }> {
  const hi = pref.language === "HI";
  const response = (text: string, changed = false) => ({ result: { text, language: pref.language, changed } });
  if (plan.action === "CHAT") return response(plan.reply || (hi ? "मैं सुन रही हूँ। आप क्या कहना चाहेंगे?" : "I'm listening. What would you like to share?"));
  if (plan.action === "READ_VITALS") {
    const v = await TelemetryService.getLatestVitals(auth, elder.id);
    const when = v.timestamp ? new Date(v.timestamp).toLocaleString(hi ? "hi-IN" : "en-IN", { timeZone: elder.timezone }) : "unknown";
    return response(hi
      ? `आखिरी उपलब्ध रीडिंग: धड़कन ${v.heartRate ?? "उपलब्ध नहीं"}, ऑक्सीजन ${v.spo2 ?? "उपलब्ध नहीं"} प्रतिशत। समय: ${when}। ${v.freshness !== "ONLINE" ? "यह ताज़ा रीडिंग नहीं है। " : ""}${v.simulated ? "यह सिमुलेटेड डेटा है।" : ""}`
      : `The last available reading was pulse ${v.heartRate ?? "unavailable"} beats per minute and oxygen ${v.spo2 ?? "unavailable"} percent, recorded ${when}. ${v.freshness !== "ONLINE" ? "This is not a fresh reading. " : ""}${v.simulated ? "This is simulated data." : ""}`);
  }
  if (plan.action === "READ_DEVICE") {
    const v = await TelemetryService.getTelemetryStatus(auth, elder.id);
    return response(hi ? `डिवाइस की स्थिति: ${v.freshness}।` : `Your device data status is ${v.freshness.toLowerCase()}.`);
  }
  if (plan.action === "READ_MEDICATION") {
    const meds = await MedicationService.list(auth, elder.id);
    const next = meds.flatMap(m => m.doses.map(d => ({ ...d, name: m.name }))).filter(d => ["DUE", "UPCOMING"].includes(d.status)).sort((a, b) => +new Date(a.scheduledFor) - +new Date(b.scheduledFor))[0];
    return response(next ? (hi ? `दर्ज शेड्यूल में अगली दवा ${next.name}, ${formatTimeInZone(new Date(next.scheduledFor), elder.timezone)} बजे है।` : `Your recorded schedule lists ${next.name} next, at ${formatTimeInZone(new Date(next.scheduledFor), elder.timezone)}.`) : (hi ? "दर्ज शेड्यूल में अभी कोई अगली दवा नहीं मिली।" : "I couldn't find an upcoming dose in your recorded schedule."));
  }
  if (plan.action === "READ_REMINDERS") {
    const reminders = (await ReminderService.list(auth, elder.id)).filter(r => r.status === "PENDING").slice(0, 3);
    const routines = await SageService.routines(auth);
    return response((reminders.length ? reminders.map(r => `${r.text}, ${new Date(r.dueAt).toLocaleString(hi ? "hi-IN" : "en-IN", { timeZone: elder.timezone })}`).join(". ") : hi ? "अभी कोई एक बार वाला रिमाइंडर नहीं है।" : "You have no upcoming one-off reminders.") + (routines.length ? (hi ? ` आपके ${routines.length} दोहराए जाने वाले रिमाइंडर भी हैं।` : ` You also have ${routines.length} recurring reminders.`) : ""));
  }
  if (plan.action === "SOS" || plan.action === "REPORT_FALL") {
    if (plan.action === "SOS") await AlertService.triggerSOS(auth, elder.id, "VOICE_SOS");
    else await AlertService.createAlert({ elderId: elder.id, type: "FALL", severity: "EMERGENCY", triggerSource: "VOICE_SOS", dedupeKey: `VOICE_FALL:${elder.id}`, timelineNote: "Fall reported by the elder through the voice assistant." });
    return response(hi ? "आपका मदद का अनुरोध सिस्टम में दर्ज हो गया है। स्क्रीन पर अलर्ट की स्थिति देखें। मैं यह पुष्टि नहीं कर सकती कि किसी ने जवाब दिया है।" : "Your help request has been recorded in the alert system. Check the alert status on screen. I cannot confirm that anyone has responded.", true);
  }
  if (plan.action === "OPEN_COMMUNITY") return response(hi ? "मोहल्ले में सत्यापित छोटी मुलाकातों की सुविधा अभी बननी बाकी है। चाहें तो मैं आपके देखभालकर्ता से संपर्क करने का अनुरोध भेज सकती हूँ।" : "Verified local meetups are still planned. I can help you request contact from your caregiver if you would like.");
  if (plan.action === "SAVE_MEMORY" && !pref.memoryEnabled) return response(hi ? "पहले सेटिंग्स में याद रखने की अनुमति चालू करें। आप इसे कभी भी बंद कर सकते हैं।" : "Please enable optional memory in settings first. You can switch it off at any time.");
  // Non-emergency changes need a server-bound confirmation, not an LLM's "yes".
  if (plan.action === "SET_REMINDER") validateReminderPlan(plan, elder.timezone);
  const id = randomUUID();
  const label = plan.action === "SET_REMINDER" ? reminderDescription(plan, elder.timezone, pref.language)
    : plan.action === "CONTACT_CAREGIVER" ? (hi ? "अपने जुड़े हुए देखभालकर्ताओं को संपर्क का अनुरोध भेजें" : "Send a contact request to your linked caregivers")
    : plan.action === "UPDATE_PREFERENCES" ? `${hi ? "बात करने की सेटिंग" : "Interaction settings"}: ${plan.language || pref.language}, ${plan.mode || pref.mode}${plan.time ? `, ${plan.time}` : ""}`
    : plan.action === "SAVE_MEMORY" ? `${hi ? "याद रखें" : "Remember"}: ${plan.text}`
    : hi ? "सभी सहेजी गई बातचीत की यादें हटाएँ" : "Delete all saved companion memories";
  const pending = { id, plan, label, expiresAt: Date.now() + 5 * 60000 };
  return { pending, result: { text: hi ? `क्या मैं यह कर दूँ? ${label}` : `Shall I do this? ${label}`, language: pref.language, pending: { id, label }, changed: false } };
}

function validateReminderPlan(plan: SagePlan, timezone: string): Date {
  if (!plan.text.trim()) throw AppError.validation("Please say what the reminder is for.");
  if (plan.repeat === "WEEKLY" && !plan.daysOfWeek.length) throw AppError.validation("Please specify the days of the week.");
  const due = localInstant(plan.date, plan.time, timezone);
  if (plan.repeat === "WEEKLY" && !plan.daysOfWeek.includes(new Date(`${plan.date}T12:00:00Z`).getUTCDay())) throw AppError.validation("The first reminder date must match one of the selected weekdays. Please specify it again.");
  if (due <= new Date() || due.getTime() > Date.now() + 365 * 86400000) throw AppError.validation("Please choose a future reminder time within one year.");
  return due;
}

function reminderDescription(plan: SagePlan, timezone: string, language: "EN" | "HI"): string {
  const hi = language === "HI";
  const when = localInstant(plan.date, plan.time, timezone).toLocaleString(hi ? "hi-IN" : "en-IN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
  const names = hi ? ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"] : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const repeat = plan.repeat === "DAILY" ? hi ? "हर दिन" : "every day" : plan.repeat === "WEEKLY" ? `${hi ? "हर" : "every"} ${plan.daysOfWeek.map(d => names[d]).join(", ")}` : hi ? "एक बार" : "once";
  return `${plan.text} — ${when}, ${repeat} (${timezone})`;
}

async function executeWrite(auth: AuthContext, elder: Elder, plan: SagePlan, actionId: string, language: "EN" | "HI"): Promise<SageResult> {
  const hi = language === "HI";
  let text: string;
  switch (plan.action) {
    case "SET_REMINDER": {
      const due = validateReminderPlan(plan, elder.timezone);
      if (plan.repeat === "NONE") await ReminderService.create(auth, elder.id, { id: actionId, text: plan.text, dueAt: due, source: "VOICE" });
      else {
        const daysOfWeek = plan.repeat === "DAILY" ? [] : [...new Set(plan.daysOfWeek)];
        await prisma.sageRoutine.upsert({ where: { id: actionId }, create: { id: actionId, elderId: elder.id, text: plan.text, time: plan.time, daysOfWeek, timezone: elder.timezone, nextDueAt: due }, update: {} });
      }
      text = hi ? `रिमाइंडर सहेज दिया: ${reminderDescription(plan, elder.timezone, language)}।` : `Saved your reminder: ${reminderDescription(plan, elder.timezone, language)}.`;
      break;
    }
    case "CONTACT_CAREGIVER": {
      const links = await prisma.caregiverRelationship.findMany({ where: { elderId: elder.id, status: "ACTIVE", caregiver: { status: "ACTIVE", deletedAt: null } } });
      if (!links.length) throw AppError.conflict("No active caregiver is linked. Please use your usual contact method.");
      for (const link of links) await NotificationService.create({ id: stableId(`${actionId}:${link.caregiverId}`), recipientUserId: link.caregiverId, type: "CAREGIVER_MESSAGE", title: "Your elder would like to speak with you", body: "Requested contact through the voice assistant. This is an in-app request, not a completed phone call." });
      text = hi ? "संपर्क का अनुरोध आपके देखभालकर्ताओं के इनबॉक्स में भेज दिया है। फोन कॉल नहीं की गई है।" : "I sent a contact request to your caregivers' inboxes. This has not placed a phone call.";
      break;
    }
    case "UPDATE_PREFERENCES": {
      const old = await SageService.preferences(auth);
      const input = sagePreferencesSchema.parse({ language: plan.language || old.language, mode: plan.mode || old.mode, speechRate: old.speechRate, checkInTimes: plan.time ? [plan.time] : old.checkInTimes, quietStart: old.quietStart, quietEnd: old.quietEnd, memoryEnabled: old.memoryEnabled });
      await prisma.sagePreference.update({ where: { elderId: elder.id }, data: input });
      language = input.language;
      text = language === "HI" ? "आपकी भाषा और बातचीत की सेटिंग सहेज दी है।" : "Your language and interaction settings are saved.";
      break;
    }
    case "SAVE_MEMORY": {
      const pref = await SageService.preferences(auth);
      if (!pref.memoryEnabled) throw AppError.forbidden("Companion memory is switched off.");
      const fact = plan.text.trim().slice(0, 140);
      if (!fact) throw AppError.validation("Please say what you want remembered.");
      await prisma.sagePreference.update({ where: { elderId: elder.id }, data: { memories: [...new Set([...pref.memories, fact])].slice(-10) } });
      text = hi ? `आपकी अनुमति से याद रखा: ${fact}।` : `Saved with your permission: ${fact}.`;
      break;
    }
    case "FORGET_MEMORY":
      await prisma.sagePreference.update({ where: { elderId: elder.id }, data: { memories: [] } });
      text = hi ? "सहेजी गई बातचीत की यादें हटा दी हैं।" : "Your saved companion memories have been deleted.";
      break;
    default: throw AppError.validation("This action cannot be confirmed.");
  }
  await AuditService.record({ actorUserId: auth.userId, action: `sage.${plan.action.toLowerCase()}`, resourceType: "SageAction", resourceId: actionId });
  return { text, language, changed: true, ...(["FORGET_MEMORY", "UPDATE_PREFERENCES"].includes(plan.action) ? { resetContext: true } : {}) };
}

// Exported for meaningful model-boundary tests; no provider call executes a write itself.
export const sageTesting = { dispatch, executeWrite, validateReminderPlan, YES, NO, nextOccurrence };
