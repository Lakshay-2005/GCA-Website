import { z } from "zod";
import { HHMM } from "../services/sage.schedule";

export const sagePreferencesSchema = z.object({
  language: z.enum(["EN", "HI"]), mode: z.enum(["ON_DEMAND", "REMINDERS_ONLY", "SCHEDULED"]),
  speechRate: z.number().min(0.7).max(1.2),
  checkInTimes: z.array(z.string().regex(HHMM)).max(4),
  quietStart: z.string().regex(HHMM), quietEnd: z.string().regex(HHMM), memoryEnabled: z.boolean(),
}).strict().refine(p => p.mode !== "SCHEDULED" || p.checkInTimes.length > 0, "Choose at least one check-in time.");

export const sageTurnSchema = z.object({
  sessionId: z.string().uuid(), requestId: z.string().uuid(), text: z.string().trim().min(1).max(1500),
}).strict();
export const sageAudioSchema = z.object({ sessionId: z.string().uuid(), requestId: z.string().uuid() }).strict();
export const sageConfirmSchema = z.object({
  sessionId: z.string().uuid(), requestId: z.string().uuid(), actionId: z.string().uuid(), confirmed: z.boolean(),
}).strict();
export type SagePreferencesInput = z.infer<typeof sagePreferencesSchema>;
