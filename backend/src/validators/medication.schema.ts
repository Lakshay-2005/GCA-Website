import { z } from "zod";

export const medicationIdParamSchema = z.object({ medicationId: z.string().uuid() });
export const doseIdParamSchema = z.object({ medicationId: z.string().uuid() });

export const createMedicationSchema = z.object({
  name: z.string().min(1).max(120),
  dosage: z.string().min(1).max(80),
  instructions: z.string().max(1000).optional(),
  scheduleTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/)).min(1),
});

export const updateMedicationSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  dosage: z.string().min(1).max(80).optional(),
  instructions: z.string().max(1000).optional(),
  scheduleTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/)).min(1).optional(),
  isActive: z.boolean().optional(),
});

export const confirmMedicationSchema = z.object({
  doseId: z.string().uuid().optional(),
});

export const skipDoseSchema = z.object({
  doseId: z.string().uuid(),
});

export const snoozeDoseSchema = z.object({
  doseId: z.string().uuid(),
  minutes: z.number().int().min(5).max(30).default(10),
});
