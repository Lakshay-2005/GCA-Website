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

export const simulateTelemetrySchema = z.object({
  heartRate: z.number().int().min(20).max(220).optional(),
  spo2: z.number().int().min(50).max(100).optional(),
  fallStatus: z.boolean().optional(),
  wifiRssi: z.number().int().min(-120).max(0).optional(),
});
