import { z } from "zod";

export const deviceIdParamSchema = z.object({ deviceId: z.string().uuid() });

export const registerDeviceSchema = z.object({
  deviceIdentifier: z.string().min(3).max(120),
  firmwareVersion: z.string().max(60).optional(),
});

export const assignDeviceSchema = z.object({
  elderId: z.string().uuid(),
  telemetrySource: z.object({
    type: z.literal("THINGSPEAK"),
    channelId: z.string().min(1),
  }),
});

export const updateDeviceSchema = z.object({
  firmwareVersion: z.string().max(60).optional(),
});

export const setDeviceStatusSchema = z.object({
  status: z.enum(["ACTIVE", "DISABLED"]),
});
