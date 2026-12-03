import type { UserRole } from "@prisma/client";

/** Authenticated user context attached to every request after auth middleware. */
export interface AuthContext {
  userId: string;
  role: UserRole;
  email: string;
}

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  type: "access";
}

export interface RefreshTokenPayload {
  sub: string;
  type: "refresh";
  jti: string;
}

/** Normalized telemetry — the only shape the rest of the app is allowed to depend on (docs/06 §14). */
export interface NormalizedTelemetry {
  heartRate: number | null;
  spo2: number | null;
  fallStatus: boolean;
  wifiRssi: number | null;
  /** Source timestamp (ThingSpeak created_at, or generation time for simulated data). */
  timestamp: string;
  /** ThingSpeak entry_id; absent for simulated readings. */
  entryId?: number | null;
  /** Firmware fall-event sequence number (field5), when the firmware reports one. */
  fallEventSeq?: number | null;
  /** Firmware local SIM900A fallback status (field6): 0 none, 1 modem accepted, 2 failed. */
  fallbackSmsStatus?: number | null;
  /** Firmware >= 0.6.0 only: movement (g), quality proxy (0-100) and off-wrist flag. Null when not reported. */
  accelDynG?: number | null;
  signalQuality?: number | null;
  offWrist?: boolean | null;
  /** Raw values that were present but outside plausible ranges and therefore discarded. */
  rejectedFields?: string[];
  /** True when produced by the mock provider or the simulate endpoint, never a real sensor. */
  simulated?: boolean;
}

export type DeviceFreshness = "ONLINE" | "STALE" | "OFFLINE" | "NO_DATA";
