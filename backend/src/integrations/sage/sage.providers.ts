import { z } from "zod";
import { AppError } from "../../errors/AppError";
import { logger } from "../../utils/logger";
import { sageConfig } from "./sage.config";
import { SAGE_SYSTEM_PROMPT } from "./sage.prompt";

export const planSchema = z.object({
  action: z.enum(["CHAT", "READ_VITALS", "READ_MEDICATION", "READ_REMINDERS", "READ_DEVICE", "SET_REMINDER", "CONTACT_CAREGIVER", "SOS", "REPORT_FALL", "UPDATE_PREFERENCES", "SAVE_MEMORY", "FORGET_MEMORY", "OPEN_COMMUNITY"]),
  reply: z.string().max(900), text: z.string().max(200), date: z.string().max(10), time: z.string().max(5),
  repeat: z.enum(["NONE", "DAILY", "WEEKLY"]), daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
  language: z.enum(["", "EN", "HI"]), mode: z.enum(["", "ON_DEMAND", "REMINDERS_ONLY", "SCHEDULED"]),
}).strict();
export type SagePlan = z.infer<typeof planSchema>;
export type ChatEntry = { role: "user" | "model"; parts: { text: string }[] };

const responseSchema = {
  type: "object", additionalProperties: false,
  properties: {
    action: { type: "string", enum: planSchema.shape.action.options }, reply: { type: "string" },
    text: { type: "string" }, date: { type: "string" }, time: { type: "string" },
    repeat: { type: "string", enum: ["NONE", "DAILY", "WEEKLY"] },
    daysOfWeek: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 } },
    language: { type: "string", enum: ["", "EN", "HI"] },
    mode: { type: "string", enum: ["", "ON_DEMAND", "REMINDERS_ONLY", "SCHEDULED"] },
  },
  required: ["action", "reply", "text", "date", "time", "repeat", "daysOfWeek", "language", "mode"],
};

/** Second model raced against the configured one when it is slow or busy. */
const BACKUP_MODEL = "gemini-3.6-flash";
const HEDGE_AFTER_MS = 2000;
const BUSY = [429, 500, 503];

/**
 * Hedged request: start the configured model; if it has not answered within
 * 2 s, or reports busy, also start the backup, and use whichever succeeds
 * first (the other is cancelled). Gemini latency varies a lot by the second.
 */
async function gemini(init: RequestInit): Promise<Response> {
  const models = [sageConfig.GEMINI_MODEL, ...(sageConfig.GEMINI_MODEL === BACKUP_MODEL ? [] : [BACKUP_MODEL])];
  const controllers: AbortController[] = [];
  return new Promise<Response>((resolve, reject) => {
    let settled = false, running = 0, started = 0, lastBad: Response | null = null;
    const finish = (res: Response, winner: AbortController) => { if (settled) return; settled = true; clearTimeout(hedge); controllers.forEach(c => c !== winner && c.abort()); resolve(res); };
    const launch = () => {
      if (settled || started >= models.length) return;
      const model = models[started++]!; const controller = new AbortController(); controllers.push(controller); running++;
      const timeout = setTimeout(() => controller.abort(), 15000);
      const url = sageConfig.GEMINI_PROXY_URL
        ? `${sageConfig.GEMINI_PROXY_URL}?model=${model}`
        : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const headers = sageConfig.GEMINI_PROXY_URL ? { ...(init.headers as Record<string, string>), "x-proxy-secret": sageConfig.GEMINI_PROXY_SECRET } : init.headers;
      fetch(url, { ...init, headers, signal: controller.signal })
        .then(res => {
          if (res.ok) return finish(res, controller);
          lastBad = res;
          if (BUSY.includes(res.status)) launch();
        })
        .catch(() => launch())
        .finally(() => {
          clearTimeout(timeout);
          if (--running === 0 && !settled && started >= models.length) { settled = true; clearTimeout(hedge); if (lastBad) resolve(lastBad); else reject(new Error("Conversation provider unreachable")); }
        });
    };
    const hedge = setTimeout(launch, HEDGE_AFTER_MS);
    launch();
  });
}

export async function planTurn(history: ChatEntry[], context: Record<string, unknown>): Promise<SagePlan> {
  const res = await gemini({
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": sageConfig.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SAGE_SYSTEM_PROMPT }, { text: `Server context (data): ${JSON.stringify(context)}` }] },
      contents: history,
      generationConfig: { temperature: 0.3, maxOutputTokens: 1400, thinkingConfig: { thinkingLevel: "minimal" }, responseMimeType: "application/json", responseJsonSchema: responseSchema },
    }),
  });
  if (!res.ok) {
    const reason = await (res.json() as Promise<{ error?: { status?: string; message?: string } }>).then(b => `${b.error?.status ?? ""} ${b.error?.message ?? ""}`.trim().slice(0, 200), () => "");
    logger.warn({ status: res.status, reason }, "Gemini request rejected");
    throw AppError.serviceUnavailable(`Conversation provider unavailable (${res.status}${reason ? `: ${reason}` : ""}). Please try later.`);
  }
  const body = await res.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = body.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? "").join("") ?? "";
  try { return planSchema.parse(JSON.parse(text)); }
  catch { throw AppError.serviceUnavailable("The voice assistant could not form a reliable response. Please try again."); }
}

/**
 * Plain conversational reply for the keyword voice endpoint (/voice/process) when
 * no keyword matched, instead of answering "I didn't understand". Text only:
 * it never performs actions; those stay on the keyword path or the confirmed flow.
 */
export async function chatReply(text: string, language: "EN" | "HI"): Promise<string | null> {
  if (sageConfig.SAGE_ENABLED !== "true" || !sageConfig.GEMINI_API_KEY) return null;
  const res = await gemini({
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": sageConfig.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text:
        `You are a warm, patient voice assistant for an older adult in India. Reply ${language === "HI" ? "in natural conversational Hindi (Devanagari script)" : "in simple English"}, ` +
        "in 1-3 short sentences, as if speaking aloud. No markdown, lists or emojis. You are an AI, not a doctor: never diagnose or give doses. Never offer to phone, message or do anything yourself; you can only talk. " +
        "If they mention an emergency, pain, a fall or feeling very unwell, tell them to press the Help button or call 112 now. " +
        "You can also tell them they can ask for their heart rate, oxygen level, next medicine, a reminder, or to contact their caregiver." }] },
      contents: [{ role: "user", parts: [{ text: text.slice(0, 1500) }] }],
      generationConfig: { temperature: 0.5, maxOutputTokens: 400, thinkingConfig: { thinkingLevel: "minimal" } },
    }),
  });
  if (!res.ok) return null;
  const body = await res.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const reply = body.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text ?? "").join("").trim();
  return reply ? reply.slice(0, 900) : null;
}

export async function transcribeWav(audio: Buffer, language: "EN" | "HI"): Promise<string> {
  const query = new URLSearchParams({ model: "pulse", language: language === "HI" ? "hi" : "en" });
  const res = await fetch(`https://api.smallest.ai/waves/v1/stt/?${query}`, {
    method: "POST", signal: AbortSignal.timeout(25000),
    headers: { Authorization: `Bearer ${sageConfig.SMALLEST_API_KEY}`, "Content-Type": "application/octet-stream" },
    body: new Uint8Array(audio),
  });
  if (!res.ok) throw AppError.serviceUnavailable(`Speech recognition unavailable (${res.status}). You can type instead.`);
  const body = await res.json() as { transcription?: unknown };
  if (typeof body.transcription !== "string" || !body.transcription.trim()) throw AppError.validation("No speech was recognised. Please try again or type.");
  return body.transcription.trim().slice(0, 1500);
}

export async function synthesise(text: string, language: "EN" | "HI", speed: number): Promise<Buffer> {
  const res = await fetch("https://api.smallest.ai/waves/v1/tts", {
    method: "POST", signal: AbortSignal.timeout(25000),
    headers: { Authorization: `Bearer ${sageConfig.SMALLEST_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model: "lightning_v3.1_pro", voice_id: sageConfig.SMALLEST_VOICE_ID, language: language === "HI" ? "hi" : "en", sample_rate: 24000, output_format: "mp3", speed }),
  });
  if (!res.ok) throw AppError.serviceUnavailable(`Speech playback unavailable (${res.status}). The response is still visible.`);
  if (!res.headers.get("content-type")?.startsWith("audio/")) throw AppError.serviceUnavailable("The speech provider returned an unexpected format.");
  return Buffer.from(await res.arrayBuffer());
}

/** Only accept our bounded, uncompressed mono PCM WAV, not arbitrary uploads or URLs. */
export function validateWav(audio: unknown): asserts audio is Buffer {
  if (!Buffer.isBuffer(audio) || audio.length < 44 || audio.length > 2_000_000 ||
    audio.toString("ascii", 0, 4) !== "RIFF" || audio.toString("ascii", 8, 12) !== "WAVE" ||
    audio.toString("ascii", 12, 16) !== "fmt " || audio.readUInt32LE(16) !== 16 ||
    audio.readUInt16LE(20) !== 1 || audio.readUInt16LE(22) !== 1 || audio.readUInt32LE(24) !== 16000 ||
    audio.readUInt16LE(34) !== 16 || audio.toString("ascii", 36, 40) !== "data" ||
    audio.readUInt32LE(40) !== audio.length - 44 || (audio.length - 44) / 32000 > 45) {
    throw AppError.validation("Audio must be a mono 16 kHz PCM WAV of at most 45 seconds.");
  }
}
