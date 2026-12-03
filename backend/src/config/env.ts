import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const booleanFromString = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === "boolean" ? v : ["1", "true", "yes", "on"].includes(v.trim().toLowerCase())));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  API_BASE_PATH: z.string().default("/api/v1"),
  // Comma-separated list of allowed browser origins, e.g. "https://gca.example.com,http://localhost:3000".
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  // Express "trust proxy" setting. Required behind Render/Railway/Vercel-style proxies so rate
  // limiting keys on the real client IP instead of the proxy's. "false" | "true" | hop count.
  TRUST_PROXY: z.string().default("false"),
  // Auth attempts allowed per IP per 15 minutes (login/register/refresh/reset).
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  // Public base URL of this backend (used to build provider webhook callback URLs).
  PUBLIC_BACKEND_URL: z.string().url().optional(),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required (PostgreSQL connection string)"),

  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),

  // "mock" (default) generates clearly-labelled simulated telemetry in-process; "thingspeak" polls the real API.
  TELEMETRY_MODE: z.enum(["mock", "thingspeak"]).default("mock"),
  THINGSPEAK_BASE_URL: z.string().default("https://api.thingspeak.com"),
  // Fallback read key used when a device's telemetry source has no per-channel key. ThingSpeak read keys
  // are per channel, so this only works for a single private channel. Public channels need no key.
  THINGSPEAK_READ_API_KEY: z
    .string()
    .optional()
    // Template placeholders ("replace-with-real-key") are treated as "not configured".
    .transform((v) => (v && !/^(replace|change-me|your[-_])/i.test(v.trim()) ? v.trim() : undefined)),
  THINGSPEAK_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).default(20000),
  // Entries fetched per poll. Covering several firmware upload intervals lets the backend catch up after
  // short outages without missing a fall-flagged entry.
  THINGSPEAK_FETCH_RESULTS: z.coerce.number().int().min(1).max(8000).default(100),
  THINGSPEAK_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10000),

  // Complete days of wearable data needed before the personal baseline is shown (14 by default; lower only to demo).
  BASELINE_REQUIRED_DAYS: z.coerce.number().int().min(1).max(60).default(14),

  // Personal-baseline detector (shadow mode). Unset ML_SERVICE_URL = feature off. The service is private:
  // only this backend calls it, with the shared token.
  ML_SERVICE_URL: z.string().url().optional().or(z.literal("").transform(() => undefined)),
  ML_SERVICE_TOKEN: z.string().trim().min(16).optional().or(z.literal("").transform(() => undefined)),
  ML_JOB_INTERVAL_MS: z.coerce.number().int().min(60000).default(900000),
  ML_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).default(90000),

  DEVICE_STALE_THRESHOLD_MS: z.coerce.number().int().min(1000).default(60000),
  DEVICE_OFFLINE_THRESHOLD_MS: z.coerce.number().int().min(1000).default(180000),
  // Shared key the wearable sends (X-Device-Key) to read its config from GET /device-config/:id. Unset = endpoint disabled.
  DEVICE_CONFIG_KEY: z.string().trim().min(16).optional().or(z.literal("").transform(() => undefined)),

  // Required caregiver acknowledgement window for EMERGENCY alerts (from caregiver-notification initiation).
  CAREGIVER_ACK_TIMEOUT_MS: z.coerce.number().int().min(1000).default(60000),
  // Window after trusted-contact notification before the emergency-services marker is recorded.
  TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS: z.coerce.number().int().min(1000).default(300000),
  ESCALATION_CHECK_INTERVAL_MS: z.coerce.number().int().min(500).default(5000),

  VOICE_PROVIDER: z.string().default("mock"),

  // ── Notifications ──────────────────────────────────────────────────────
  // "mock" = simulated (nothing leaves the server; deliveries are recorded as SIMULATED).
  NOTIFICATION_EMAIL_PROVIDER: z.enum(["mock"]).default("mock"),
  // "mock" | "exotel" | "none" ("none" records NOT_CONFIGURED instead of simulating).
  NOTIFICATION_SMS_PROVIDER: z.enum(["mock", "exotel", "none"]).default("mock"),
  NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  NOTIFICATION_RETRY_BASE_MS: z.coerce.number().int().min(100).default(15000),
  DELIVERY_CHECK_INTERVAL_MS: z.coerce.number().int().min(500).default(5000),
  // Default country code applied to 10-digit local numbers when normalizing to E.164.
  SMS_DEFAULT_COUNTRY_CODE: z.string().regex(/^\d{1,3}$/).default("91"),

  // Exotel (only read when NOTIFICATION_SMS_PROVIDER=exotel). See docs/SMS_AND_ESCALATION.md.
  EXOTEL_API_KEY: z.string().optional(),
  EXOTEL_API_TOKEN: z.string().optional(),
  EXOTEL_ACCOUNT_SID: z.string().optional(),
  EXOTEL_SUBDOMAIN: z.string().default("api.exotel.com"),
  EXOTEL_SENDER_ID: z.string().optional(),
  EXOTEL_DLT_ENTITY_ID: z.string().optional(),
  EXOTEL_DLT_TEMPLATE_ID_CAREGIVER_ALERT: z.string().optional(),
  EXOTEL_DLT_TEMPLATE_ID_ESCALATION: z.string().optional(),
  // Shared secret appended to the StatusCallback URL; webhook calls without it are rejected.
  SMS_WEBHOOK_SECRET: z.string().optional(),

  // Allows the demo seed to run when NODE_ENV=production (never set this for a real deployment).
  ALLOW_DEMO_SEED: booleanFromString.default(false),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration. Check backend/.env against .env.example.");
}

const data = parsed.data;

/** Problems that make a production deployment unsafe. Startup fails rather than running insecurely. */
export function productionConfigErrors(cfg: typeof data): string[] {
  const errors: string[] = [];
  for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const) {
    const value = cfg[key];
    if (value.length < 32 || /change-me/i.test(value)) errors.push(`${key} must be a random value of at least 32 characters.`);
  }
  if (cfg.JWT_ACCESS_SECRET === cfg.JWT_REFRESH_SECRET) errors.push("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ.");
  if (cfg.CORS_ORIGIN.split(",").some((o) => o.trim() === "*")) errors.push("CORS_ORIGIN must list explicit origins in production.");
  if (cfg.NOTIFICATION_SMS_PROVIDER === "exotel" && !cfg.SMS_WEBHOOK_SECRET) {
    errors.push("SMS_WEBHOOK_SECRET is required when NOTIFICATION_SMS_PROVIDER=exotel.");
  }
  return errors;
}

if (data.NODE_ENV === "production") {
  const errors = productionConfigErrors(data);
  if (errors.length) {
    // eslint-disable-next-line no-console
    console.error("Unsafe production configuration:", errors);
    throw new Error("Unsafe production configuration. See errors above.");
  }
}

export const env = data;
export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

export const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export function trustProxySetting(): boolean | number {
  const v = env.TRUST_PROXY.trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false" || v === "") return false;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : false;
}
