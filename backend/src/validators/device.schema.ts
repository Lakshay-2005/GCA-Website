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
    // ThingSpeak channel IDs are numeric. Non-numeric IDs are accepted only in TELEMETRY_MODE=mock
    // (simulated sources) and are reported as INVALID_CHANNEL when real polling is enabled.
    channelId: z.string().trim().min(1).max(32),
    // Read key for a private channel. Write-only: never returned by the API.
    readApiKey: z.string().trim().min(8).max(64).optional(),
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
