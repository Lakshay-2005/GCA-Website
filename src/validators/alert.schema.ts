import { z } from "zod";

export const alertIdParamSchema = z.object({ alertId: z.string().uuid() });
export const emergencyIdParamSchema = z.object({ emergencyId: z.string().uuid() });

export const listAlertsQuerySchema = z.object({
  elderId: z.string().uuid().optional(),
  status: z.string().optional(),
  severity: z.string().optional(),
  type: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const resolveAlertSchema = z.object({
  resolutionNote: z.string().max(2000).optional(),
});

export const falsePositiveSchema = z.object({
  reason: z.string().max(2000).optional(),
});

export const triggerSosSchema = z.object({
  elderId: z.string().uuid().optional(),
  source: z.enum(["WEB_SOS", "VOICE_SOS"]).default("WEB_SOS"),
});
