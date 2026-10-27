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
  timestamp: string;
}

export type DeviceFreshness = "ONLINE" | "STALE" | "OFFLINE";
