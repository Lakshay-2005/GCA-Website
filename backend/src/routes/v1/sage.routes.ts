import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { asyncHandler } from "../../utils/asyncHandler";
import { sendSuccess } from "../../utils/response";
import { AppError } from "../../errors/AppError";
import { ownElder, SageService } from "../../services/sage.service";
import { sageAudioSchema, sageConfirmSchema, sagePreferencesSchema, sageTurnSchema } from "../../validators/sage.schema";

const router = Router();
router.use(asyncHandler(async (req, _res, next) => {
  if (!req.auth) throw AppError.unauthorized();
  await ownElder(req.auth);
  next();
}));
router.use(rateLimit({
  windowMs: 60000, limit: 35, keyGenerator: req => req.auth!.userId,
  standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Please wait before making another voice request." } },
}));
router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

router.get("/preferences", asyncHandler(async (req, res) => sendSuccess(res, await SageService.preferences(req.auth!))));
router.put("/preferences", asyncHandler(async (req, res) => sendSuccess(res, await SageService.savePreferences(req.auth!, sagePreferencesSchema.parse(req.body)))));
router.delete("/memory", asyncHandler(async (req, res) => sendSuccess(res, await SageService.clearMemory(req.auth!))));
router.post("/sessions", asyncHandler(async (req, res) => sendSuccess(res, await SageService.start(req.auth!))));
router.delete("/sessions/:id", asyncHandler(async (req, res) => sendSuccess(res, await SageService.end(req.auth!, z.string().uuid().parse(req.params.id)))));
router.post("/turn", asyncHandler(async (req, res) => {
  const { speak, ...input } = sageTurnSchema.extend({ speak: z.boolean().optional() }).parse(req.body);
  const reply = await SageService.turn(req.auth!, input);
  sendSuccess(res, speak ? { ...reply, audio: await SageService.speechBase64(req.auth!, input.sessionId, input.requestId) } : reply);
}));
router.post("/voice-turn", express.raw({ type: "audio/wav", limit: "1500kb" }), asyncHandler(async (req, res) => {
  const q = sageAudioSchema.parse(req.query);
  sendSuccess(res, await SageService.voiceTurn(req.auth!, q.sessionId, q.requestId, req.body));
}));
router.post("/confirm", asyncHandler(async (req, res) => {
  const p = sageConfirmSchema.parse(req.body);
  const reply = await SageService.turn(req.auth!, { sessionId: p.sessionId, requestId: p.requestId, text: p.confirmed ? "yes" : "cancel", confirm: { actionId: p.actionId, confirmed: p.confirmed } });
  sendSuccess(res, { ...reply, audio: await SageService.speechBase64(req.auth!, p.sessionId, p.requestId) });
}));
router.post("/transcribe", express.raw({ type: "audio/wav", limit: "1500kb" }), asyncHandler(async (req, res) => sendSuccess(res, await SageService.transcribe(req.auth!, req.body))));
router.post("/speech", asyncHandler(async (req, res) => {
  const p = sageAudioSchema.parse(req.body);
  const audio = await SageService.speech(req.auth!, p.sessionId, p.requestId);
  res.type("audio/mpeg").send(audio);
}));
router.post("/notification-speech", asyncHandler(async (req, res) => {
  const { notificationId } = z.object({ notificationId: z.string().uuid() }).strict().parse(req.body);
  const audio = await SageService.notificationSpeech(req.auth!, notificationId);
  res.type("audio/mpeg").send(audio);
}));
/**
 * Streamed talk turn (NDJSON, one JSON object per line): transcript as soon as it
 * is recognised, then the reply text, then reply audio sentence by sentence.
 * POST /stream?sessionId=&requestId= with either audio/wav (spoken) or JSON {text} (typed).
 */
router.post("/stream", express.raw({ type: "audio/wav", limit: "1500kb" }), asyncHandler(async (req, res) => {
  const q = sageAudioSchema.parse(req.query);
  res.status(200).set({ "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const send = (event: Record<string, unknown>) => res.write(JSON.stringify(event) + "\n");
  const started = Date.now(); const timings: Record<string, number> = {};
  try {
    let text: string;
    let records: ReturnType<typeof SageService.prefetchRecords> | undefined;
    if (Buffer.isBuffer(req.body)) {
      records = SageService.prefetchRecords(req.auth!);
      text = (await SageService.transcribe(req.auth!, req.body)).text;
      timings.stt = Date.now() - started;
      send({ type: "transcript", text });
    } else {
      text = z.object({ text: z.string().trim().min(1).max(1500) }).parse(req.body).text;
    }
    const turnMarks: Record<string, number> = {};
    const reply = await SageService.turn(req.auth!, { ...q, text }, records, turnMarks);
    timings.reply = Date.now() - started; Object.assign(timings, Object.fromEntries(Object.entries(turnMarks).map(([k, v]) => [`turn.${k}`, v])));
    send({ type: "reply", reply });
    const chunks = await SageService.speechChunks(req.auth!, q.sessionId, q.requestId);
    for (const chunk of chunks) {
      const audio = await chunk;
      if (audio) send({ type: "audio", audio: audio.toString("base64") });
      timings.firstAudio ??= Date.now() - started;
    }
    timings.total = Date.now() - started;
    send({ type: "done", timings });
  } catch (error) {
    send({ type: "error", message: error instanceof AppError ? error.message : "Something went wrong. Please try again." });
  }
  res.end();
}));

router.get("/routines", asyncHandler(async (req, res) => sendSuccess(res, await SageService.routines(req.auth!))));
router.delete("/routines/:id", asyncHandler(async (req, res) => sendSuccess(res, await SageService.cancelRoutine(req.auth!, z.string().uuid().parse(req.params.id)))));
export default router;
