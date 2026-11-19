import "dotenv/config";

const { SMALLEST_API_KEY, GEMINI_API_KEY } = process.env;
if (!SMALLEST_API_KEY || !GEMINI_API_KEY) {
  console.error("Set SMALLEST_API_KEY and GEMINI_API_KEY in backend/.env first. No provider request was made.");
  process.exit(1);
}
const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error("Invalid GEMINI_MODEL");
const voice = process.env.SMALLEST_VOICE_ID || "meher";
async function checked(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Provider check failed with HTTP ${response.status}. Check account access, credits, model/voice selection and server logs. Keys were not printed.`);
  return response;
}
// This opt-in diagnostic makes three small BILLABLE requests with synthetic text only.
console.log("Checking Smallest TTS, STT and Gemini using synthetic speech. Small provider charges may apply.");
try {
  const tts = await checked("https://api.smallest.ai/waves/v1/tts", {
    method: "POST", headers: { Authorization: `Bearer ${SMALLEST_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: "नमस्ते। मुझे कल शाम आठ बजे Anika को फोन करना याद दिलाइए।", model: "lightning_v3.1_pro", voice_id: voice, language: "hi", output_format: "mp3", sample_rate: 24000 }),
  });
  if (!tts.headers.get("content-type")?.startsWith("audio/")) throw new Error("TTS returned an unexpected response format.");
  const audio = await tts.arrayBuffer();
  console.log("PASS: Smallest TTS returned audio.");
  const stt = await checked("https://api.smallest.ai/waves/v1/stt/?model=pulse&language=hi", {
    method: "POST", headers: { Authorization: `Bearer ${SMALLEST_API_KEY}`, "Content-Type": "application/octet-stream" }, body: audio,
  });
  const transcript = await stt.json();
  if (!transcript.transcription) throw new Error("STT returned no transcription.");
  console.log("PASS: Smallest STT. Review this synthetic transcript:", transcript.transcription);
  const llm = await checked(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: 'Return a JSON object with ok set to true.' }] }], generationConfig: { maxOutputTokens: 1000, responseMimeType: "application/json", responseJsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } } }),
  });
  const output = await llm.json();
  const text = output.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("");
  if (!text || JSON.parse(text).ok !== true) throw new Error("Gemini structured-output check did not succeed.");
  console.log("PASS: Gemini structured output. Now test the website microphone and Hindi reminders on target phones.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Provider check failed.");
  process.exitCode = 1;
}
