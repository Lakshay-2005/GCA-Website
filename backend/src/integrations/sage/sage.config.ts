import { z } from "zod";

// Separate from the legacy VOICE_PROVIDER, which remains a typed-command fallback.
export const sageConfig = z.object({
  SAGE_ENABLED: z.enum(["true", "false"]).default("false"),
  SMALLEST_API_KEY: z.string().default(""),
  SMALLEST_VOICE_ID: z.string().default("meher"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().regex(/^[a-zA-Z0-9._-]+$/).default("gemini-3.5-flash-lite"),
  // Optional relay (frontend /api/gemini on Vercel, US region) for hosts in regions Gemini blocks.
  GEMINI_PROXY_URL: z.string().url().optional(),
  GEMINI_PROXY_SECRET: z.string().default(""),
  SAGE_DAILY_TURN_LIMIT: z.coerce.number().int().min(1).max(1000).default(100),
}).parse(process.env);

export function requireSageConfig(): void {
  if (sageConfig.SAGE_ENABLED !== "true" || !sageConfig.SMALLEST_API_KEY || !sageConfig.GEMINI_API_KEY) {
    throw new Error("SAGE_NOT_CONFIGURED");
  }
}
