import rateLimit from "express-rate-limit";
import { env, isTest } from "../config/env";

/*
 * Limits are kept in process memory. That is correct for a single backend
 * instance; with several instances each one counts separately, so configure a
 * shared store (e.g. rate-limit-redis) before scaling out — docs/ARCHITECTURE.md.
 * Behind a reverse proxy set TRUST_PROXY so limits key on the real client IP.
 */

/** Protects abuse-sensitive endpoints (docs/17 §25). */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  // Automated tests exercise many flows from one IP; limits are not under test there.
  skip: () => isTest,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many attempts. Please try again later." } },
});

export const emergencyRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Automated tests exercise many flows from one IP; limits are not under test there.
  skip: () => isTest,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many emergency requests. Please try again shortly." } },
});

export const generalApiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  // Automated tests exercise many flows from one IP; limits are not under test there.
  skip: () => isTest,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } },
});

/** Alert acknowledge/resolve and similar state-changing actions. */
export const sensitiveMutationRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  // Automated tests exercise many flows from one IP; limits are not under test there.
  skip: () => isTest,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down." } },
});

/** Provider webhooks (legitimate traffic is a handful of callbacks per message). */
export const webhookRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  // Automated tests exercise many flows from one IP; limits are not under test there.
  skip: () => isTest,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests." } },
});
