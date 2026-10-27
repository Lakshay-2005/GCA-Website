import { z } from "zod";
import { paginationQuerySchema } from "./pagination.schema";

const reportType = z.enum(["HEART_RATE_TREND", "SPO2_TREND", "FALL_EVENT_HISTORY", "ALERT_HISTORY", "MEDICATION_ADHERENCE", "DEVICE_CONNECTIVITY"]);

export const listReportsQuerySchema = paginationQuerySchema.extend({ type: reportType.optional() });

export const generateReportSchema = z.object({
  type: reportType,
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const createReminderSchema = z.object({
  text: z.string().trim().min(1).max(200),
  dueAt: z.coerce.date(),
});
