import { z } from "zod";

export const voiceProcessSchema = z.object({
  text: z.string().min(1).max(500),
  language: z.enum(["EN", "HI"]).default("EN"),
  elderId: z.string().uuid().optional(),
});
