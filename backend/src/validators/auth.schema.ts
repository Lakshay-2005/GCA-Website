import { z } from "zod";

/**
 * Registration is intentionally restricted to ELDER, CAREGIVER, and TRUSTED_CONTACT.
 * Users must never be able to freely select privileged administrative roles (docs/13 §6).
 */
export const registerSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(["ELDER", "CAREGIVER", "TRUSTED_CONTACT"]),
  phone: z.string().max(32).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
});

export const updateProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  phone: z.string().max(32).optional(),
  preferredLanguage: z.enum(["EN", "HI"]).optional(),
});
