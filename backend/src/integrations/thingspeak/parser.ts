import { z } from "zod";
import type { ThingSpeakChannelResponse } from "./client";

const fieldValue = z
  .union([z.string(), z.number()])
  .nullable()
  .optional()
  .transform((v) => (v === null || v === undefined ? v : String(v)));

const feedEntrySchema = z.object({
  created_at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "invalid created_at"),
  entry_id: z.number().int(),
  field1: fieldValue,
  field2: fieldValue,
  field3: fieldValue,
  field4: fieldValue,
  field5: fieldValue,
  field6: fieldValue,
  field7: fieldValue,
});

const channelResponseSchema = z.object({
  channel: z.object({ id: z.number(), name: z.string().optional(), last_entry_id: z.number().nullable().optional() }).passthrough(),
  feeds: z.array(feedEntrySchema),
});

/** Validates the raw ThingSpeak response shape before mapping. */
export function parseThingSpeakResponse(raw: unknown): ThingSpeakChannelResponse {
  return channelResponseSchema.parse(raw) as ThingSpeakChannelResponse;
}
