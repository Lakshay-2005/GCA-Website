import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  API_BASE_PATH: z.string().default("/api/v1"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required (Neon PostgreSQL connection string)"),

  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),

  // "mock" (default) generates plausible telemetry in-process so the full alert/dashboard
  // pipeline can be tested before hardware is connected; "thingspeak" polls the real API below.
  TELEMETRY_MODE: z.enum(["mock", "thingspeak"]).default("mock"),
  THINGSPEAK_BASE_URL: z.string().default("https://api.thingspeak.com"),
  THINGSPEAK_READ_API_KEY: z.string().optional(),
  THINGSPEAK_POLL_INTERVAL_MS: z.coerce.number().default(20000),

  DEVICE_STALE_THRESHOLD_MS: z.coerce.number().default(60000),
  DEVICE_OFFLINE_THRESHOLD_MS: z.coerce.number().default(180000),

  CAREGIVER_ACK_TIMEOUT_MS: z.coerce.number().default(120000),
  TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS: z.coerce.number().default(300000),

  VOICE_PROVIDER: z.string().default("mock"),

  NOTIFICATION_EMAIL_PROVIDER: z.string().default("mock"),
  NOTIFICATION_SMS_PROVIDER: z.string().default("mock"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration. Check backend/.env against .env.example.");
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";
