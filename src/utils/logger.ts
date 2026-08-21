import pino from "pino";

/**
 * Application logs (operational/debugging) are distinct from audit logs
 * (security/accountability, persisted via AuditService) — docs/17 §33.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: ["req.headers.authorization", "password", "passwordHash", "token"],
});
