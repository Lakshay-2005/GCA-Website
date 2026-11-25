import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { getVoiceProvider } from "../integrations/voice/voice.provider";
import { TelemetryService } from "./telemetry.service";
import { MedicationService } from "./medication.service";
import { AlertService } from "./alert.service";
import { NotificationService } from "./notification.service";
import { assertElderAccess } from "./access.service";
import { ReminderService, parseReminderTime, reminderSubject } from "./reminder.service";
import { formatTimeInZone } from "../utils/timezone";
import { chatReply } from "../integrations/sage/sage.providers";
import type { AuthContext } from "../types/domain";

const RESPONSES = {
  EN: {
    heartRate: (v: number | null) => (v !== null ? `Your heart rate is ${v} beats per minute.` : "Your heart rate is not available right now."),
    spo2: (v: number | null) => (v !== null ? `Your current oxygen level is ${v} percent.` : "Your oxygen level is not available right now."),
    medication: (name: string | null, time?: string) => (name ? `Your next medicine is ${name}${time ? ` at ${time}` : ""}.` : "You have no upcoming medication."),
    reminderSet: (time: string) => `Okay, I have saved a reminder for ${time}.`,
    reminderNeedsTime: "I could not find a time. Say, for example, \"remind me at 5 pm to call Anika\", or use the reminder form.",
    caregiverContacted: "I've let your caregiver know.",
    sosTriggered: "I am alerting your caregiver now. If you need urgent medical help, call 112.",
    fallReported: "I've reported the fall to your caregiver.",
    deviceOnline: "Yes, your device is connected.",
    deviceOffline: "Your device does not appear to be connected right now.",
    help: "You can ask about your heart rate, oxygen level, medicine, device status, contact your caregiver, or ask for emergency help.",
    unknown: "I didn't understand. Please try again.",
    noAccess: "I'm not able to do that for this account.",
  },
  HI: {
    heartRate: (v: number | null) => (v !== null ? `आपका हार्ट रेट ${v} प्रति मिनट है।` : "अभी आपका हार्ट रेट उपलब्ध नहीं है।"),
    spo2: (v: number | null) => (v !== null ? `आपका वर्तमान ऑक्सीजन स्तर ${v} प्रतिशत है।` : "अभी आपका ऑक्सीजन स्तर उपलब्ध नहीं है।"),
    medication: (name: string | null, time?: string) => (name ? `आपकी अगली दवा ${name}${time ? ` ${time} बजे` : ""} लेनी है।` : "आपकी कोई आगामी दवा नहीं है।"),
    reminderSet: (time: string) => `ठीक है, मैंने ${time} के लिए रिमाइंडर सहेज लिया है।`,
    reminderNeedsTime: "मुझे समय समझ नहीं आया। कृपया रिमाइंडर फ़ॉर्म का उपयोग करें।",
    caregiverContacted: "मैंने आपके देखभालकर्ता को सूचित कर दिया है।",
    sosTriggered: "मैं आपके देखभालकर्ता को सूचित कर रहा हूँ। तुरंत चिकित्सा सहायता के लिए 112 पर कॉल करें।",
    fallReported: "मैंने गिरने की सूचना आपके देखभालकर्ता को दे दी है।",
    deviceOnline: "हाँ, आपका डिवाइस जुड़ा हुआ है।",
    deviceOffline: "अभी आपका डिवाइस जुड़ा हुआ नहीं लगता।",
    help: "आप अपना हार्ट रेट, ऑक्सीजन स्तर, दवा, डिवाइस स्थिति पूछ सकते हैं, अपने देखभालकर्ता से संपर्क कर सकते हैं, या आपातकालीन मदद माँग सकते हैं।",
    unknown: "मैं समझ नहीं पाया। कृपया फिर से बोलें।",
    noAccess: "मैं इस खाते के लिए यह नहीं कर सकता।",
  },
} as const;

async function resolveElderId(auth: AuthContext, requestedElderId?: string): Promise<string> {
  if (auth.role === "ELDER") {
    const elder = await prisma.elder.findUnique({ where: { userId: auth.userId } });
    if (!elder) throw AppError.notFound("Elder profile not found.");
    return elder.id;
  }
  if (requestedElderId) return requestedElderId;
  throw AppError.validation("elderId is required for this account type.");
}

/**
 * Voice assistant backend (docs/15). Voice is only an additional interface —
 * every intent is routed through the exact same services, authorization, and
 * business logic used by the web application. No independent permission,
 * medical, or emergency logic is created here (docs/15 §7, §24).
 */
export const VoiceService = {
  async process(auth: AuthContext, input: { text: string; language: "EN" | "HI"; elderId?: string }) {
    const provider = getVoiceProvider();
    const { intent } = await provider.classify(input.text, input.language);
    const R = RESPONSES[input.language];

    let response: string = R.unknown;
    let success = true;
    let data: unknown;

    try {
      const elderId = intent === "GET_HELP" ? undefined : await resolveElderId(auth, input.elderId);

      switch (intent) {
        case "GET_HEART_RATE": {
          const vitals = await TelemetryService.getLatestVitals(auth, elderId as string);
          response = R.heartRate(vitals.heartRate);
          data = vitals;
          break;
        }
        case "GET_SPO2": {
          const vitals = await TelemetryService.getLatestVitals(auth, elderId as string);
          response = R.spo2(vitals.spo2);
          data = vitals;
          break;
        }
        case "GET_MEDICATION": {
          const medications = await MedicationService.list(auth, elderId as string);
          const nextDose = medications.flatMap((m) => m.doses.map((d) => ({ ...d, medicationName: m.name }))).find((d) => d.status === "UPCOMING" || d.status === "DUE");
          response = R.medication(nextDose?.medicationName ?? null, nextDose ? new Date(nextDose.scheduledFor).toLocaleTimeString() : undefined);
          data = nextDose ?? null;
          break;
        }
        case "SET_REMINDER": {
          // Only confirm after the reminder is actually persisted (ReminderService delivers it when due).
          const elder = await prisma.elder.findUniqueOrThrow({ where: { id: elderId as string }, select: { timezone: true } });
          const dueAt = parseReminderTime(input.text, new Date(), elder.timezone);
          if (!dueAt) {
            response = R.reminderNeedsTime;
            success = false;
            break;
          }
          const reminder = await ReminderService.create(auth, elderId as string, { text: reminderSubject(input.text), dueAt, source: "VOICE" });
          response = R.reminderSet(formatTimeInZone(dueAt, elder.timezone));
          data = reminder;
          break;
        }
        case "CONTACT_CAREGIVER": {
          await assertElderAccess(auth, elderId as string, ["SELF"]);
          const relationships = await prisma.caregiverRelationship.findMany({ where: { elderId, status: "ACTIVE" } });
          for (const rel of relationships) {
            await NotificationService.create({
              recipientUserId: rel.caregiverId,
              type: "CAREGIVER_MESSAGE",
              title: "Your elder would like to speak with you",
              body: "Requested contact through the voice assistant.",
            });
          }
          response = R.caregiverContacted;
          break;
        }
        case "TRIGGER_SOS": {
          await AlertService.triggerSOS(auth, elderId as string, "VOICE_SOS");
          response = R.sosTriggered;
          break;
        }
        case "REPORT_FALL": {
          await assertElderAccess(auth, elderId as string, ["SELF"]);
          // Attaches to an already-open voice-reported fall instead of duplicating it.
          await AlertService.createAlert({
            elderId: elderId as string,
            type: "FALL",
            severity: "EMERGENCY",
            triggerSource: "VOICE_SOS",
            dedupeKey: `VOICE_FALL:${elderId}`,
            timelineNote: "Fall reported by the elder through the voice assistant.",
          });
          response = R.fallReported;
          break;
        }
        case "GET_DEVICE_STATUS": {
          const status = await TelemetryService.getTelemetryStatus(auth, elderId as string);
          response = status.freshness === "ONLINE" ? R.deviceOnline : R.deviceOffline;
          data = status;
          break;
        }
        case "GET_HELP": {
          response = R.help;
          break;
        }
        default: {
          // No keyword matched: give a real conversational answer when the AI is configured.
          const reply = await chatReply(input.text, input.language).catch(() => null);
          response = reply ?? R.unknown;
          success = reply !== null;
        }
      }
    } catch (err) {
      success = false;
      response = err instanceof AppError && err.code === "FORBIDDEN" ? R.noAccess : R.unknown;
    }

    await prisma.voiceInteraction.create({
      data: { userId: auth.userId, language: input.language, intent, resultSummary: response, success },
    });

    return { language: input.language, intent, response, data };
  },
};
