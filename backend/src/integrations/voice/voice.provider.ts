import { env } from "../../config/env";

export type VoiceIntent =
  | "GET_HEART_RATE"
  | "GET_SPO2"
  | "GET_MEDICATION"
  | "SET_REMINDER"
  | "CONTACT_CAREGIVER"
  | "TRIGGER_SOS"
  | "REPORT_FALL"
  | "GET_DEVICE_STATUS"
  | "GET_HELP"
  | "UNKNOWN";

export interface VoiceClassification {
  intent: VoiceIntent;
  confidence: number;
}

export interface VoiceProvider {
  classify(text: string, language: "EN" | "HI"): Promise<VoiceClassification>;
}

/**
 * Speech-to-speech / NLU boundary (docs/15 §6-7, docs/06 §4.7).
 * The final implementation is owned by the algorithm/voice team and is
 * intentionally NOT hard-coded here — VoiceService depends only on this
 * interface, so a real provider can be swapped in via VOICE_PROVIDER without
 * touching any business logic. This mock uses simple bilingual keyword
 * matching so the rest of the platform (auth, permissions, alerts) can be
 * built and demonstrated end-to-end today.
 */
const KEYWORDS: Record<VoiceIntent, string[]> = {
  GET_HEART_RATE: ["heart rate", "heartrate", "pulse", "हार्ट रेट", "दिल की धड़कन"],
  GET_SPO2: ["oxygen", "spo2", "spo 2", "ऑक्सीजन"],
  GET_MEDICATION: ["medicine", "medication", "dose", "दवा", "दवाई"],
  SET_REMINDER: ["remind me", "set a reminder", "याद दिला"],
  CONTACT_CAREGIVER: ["contact my caregiver", "call my caregiver", "caregiver se baat", "caregiver से बात"],
  TRIGGER_SOS: ["emergency", "i need help", "sos", "मुझे मदद चाहिए", "help chahiye"],
  REPORT_FALL: ["i fell", "i have fallen", "मैं गिर गया", "gir gaya"],
  GET_DEVICE_STATUS: ["device connected", "is my device", "device काम कर रहा", "mera device"],
  GET_HELP: ["what can you do", "help me understand", "aap kya kar sakte", "क्या कर सकते"],
  UNKNOWN: [],
};

const mockProvider: VoiceProvider = {
  async classify(text: string): Promise<VoiceClassification> {
    const normalized = text.toLowerCase();
    for (const [intent, phrases] of Object.entries(KEYWORDS) as [VoiceIntent, string[]][]) {
      if (phrases.some((phrase) => normalized.includes(phrase.toLowerCase()))) {
        return { intent, confidence: 0.9 };
      }
    }
    return { intent: "UNKNOWN", confidence: 0 };
  },
};

export function getVoiceProvider(): VoiceProvider {
  // env.VOICE_PROVIDER selects the active implementation; only "mock" exists today.
  switch (env.VOICE_PROVIDER) {
    case "mock":
    default:
      return mockProvider;
  }
}
