import { z } from "zod";
import { isValidTimeZone } from "../utils/timezone";

export const elderIdParamSchema = z.object({ elderId: z.string().uuid() });

export const updateElderSchema = z.object({
  dateOfBirth: z.coerce.date().optional(),
  gender: z.string().max(32).optional(),
  address: z.string().max(255).optional(),
  medicalHistory: z.string().max(4000).optional(),
  careNotes: z.string().max(4000).optional(),
  interfaceMode: z.enum(["SIMPLE", "DETAILED"]).optional(),
  timezone: z.string().max(64).refine(isValidTimeZone, "Unknown IANA timezone").optional(),
});

export const createElderSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  phone: z.string().max(32).optional(),
  dateOfBirth: z.coerce.date().optional(),
  gender: z.string().max(32).optional(),
});

export const addTrustedContactSchema = z.object({
  email: z.string().email(),
  relationshipLabel: z.string().min(1).max(60),
  isPrimaryEmergencyContact: z.boolean().optional(),
});

export const contactCaregiverSchema = z.object({
  message: z.string().max(500).optional(),
});

export const updateAccessPolicySchema = z.object({
  granteeUserId: z.string().uuid(),
  updates: z.array(
    z.object({
      category: z.enum(["WEEKLY_REPORT", "MEDICATION", "DAILY_WELLNESS", "HEART_RATE", "MEDICAL_HISTORY", "CLINICAL_REPORTS"]),
      isGranted: z.boolean(),
    }),
  ).min(1),
});

const optText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === "" ? null : v));
export const emergencySettingsSchema = z.object({
  caregiverAckTimeoutSec: z.number().int().min(15).max(3600).nullable().optional(),
  trustedContactTimeoutSec: z.number().int().min(30).max(86400).nullable().optional(),
  caregiverSmsTemplate: optText(300),
  trustedContactSmsTemplate: optText(300),
  deviceFallbackSmsNumber: z
    .string()
    .trim()
    .regex(/^(\+[1-9]\d{7,14})?$/, "Use international format, e.g. +919876543210")
    .nullable()
    .optional()
    .transform((v) => (v === "" ? null : v)),
  deviceFallbackSmsMessage: optText(130),
});
