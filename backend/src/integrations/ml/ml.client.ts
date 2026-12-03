import { env } from "../../config/env";

/** What the Python service (ml/service) returns. Timestamps are UTC ISO strings. */
export interface MlAssessResponse {
  model: string;
  state: "collecting" | "ready";
  message: string;
  daysOfData: number;
  calibrationDays: number;
  lastWindowEnd?: string;
  personal?: { flags: { channel: "hr" | "spo2"; windowEnd: string; issuedAt: string; historical: boolean }[]; latestAboveThreshold: Record<string, boolean> };
  safety: { rule: string; tier: "urgent" | "caution"; channel: string; firedAt: string; value: number }[];
  sensor: { latestStatus: string; notifications: { kind: string; notifiedAt: string }[] };
  /** Score histogram (fixed bins) for the admin drift job. Stripped before the result is stored or shown. */
  outputDrift?: { edges: number[]; windows: number; hr: number[]; spo2: number[] };
}

export interface MlAssessRequest {
  spo2Scale: 1 | 2;
  utcOffsetMinutes: number;
  ts: number[];
  receivedAt: number[];
  hr: (number | null)[];
  spo2: (number | null)[];
  accel: (number | null)[];
  quality: (number | null)[];
  offWrist: boolean[];
}

export function mlConfigured(): boolean {
  return Boolean(env.ML_SERVICE_URL && env.ML_SERVICE_TOKEN);
}

/** True when the service answers /health. A sleeping free instance can take ~60 s to wake. */
export async function mlHealthy(timeoutMs = 60_000): Promise<boolean> {
  if (!mlConfigured()) return false;
  try {
    const res = await fetch(`${env.ML_SERVICE_URL!.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function assessRemote(body: MlAssessRequest): Promise<MlAssessResponse> {
  if (!mlConfigured()) throw new Error("ML service is not configured");
  const res = await fetch(`${env.ML_SERVICE_URL!.replace(/\/$/, "")}/v1/assess`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.ML_SERVICE_TOKEN}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(env.ML_REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`ML service responded ${res.status}`);
  return (await res.json()) as MlAssessResponse;
}

/** Public model/policy metadata from the service (/version). Null when off or unreachable. */
export async function mlVersion(timeoutMs = 15_000): Promise<Record<string, unknown> | null> {
  if (!mlConfigured()) return null;
  try {
    const res = await fetch(`${env.ML_SERVICE_URL!.replace(/\/$/, "")}/version`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? ((await res.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
