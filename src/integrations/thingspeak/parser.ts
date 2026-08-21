import { z } from "zod";
import type { ThingSpeakChannelResponse } from "./client";

const feedEntrySchema = z.object({
  created_at: z.string(),
  entry_id: z.number(),
  field1: z.string().nullable().optional(),
  field2: z.string().nullable().optional(),
  field3: z.string().nullable().optional(),
  field4: z.string().nullable().optional(),
});

const channelResponseSchema = z.object({
  channel: z.object({ id: z.number(), name: z.string().optional() }),
  feeds: z.array(feedEntrySchema),
});

/** Validates the raw ThingSpeak response shape before mapping (docs/10 §8). */
export function parseThingSpeakResponse(raw: unknown): ThingSpeakChannelResponse {
  return channelResponseSchema.parse(raw) as ThingSpeakChannelResponse;
}
