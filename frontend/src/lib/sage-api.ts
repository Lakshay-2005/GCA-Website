import { apiClient, API_BASE_URL, ApiClientError, tryRefresh } from "./api/client";
import { tokenStore } from "./auth/tokenStore";

export type SagePreferences = {
  language: "EN" | "HI"; mode: "ON_DEMAND" | "REMINDERS_ONLY" | "SCHEDULED";
  speechRate: number; checkInTimes: string[]; quietStart: string; quietEnd: string;
  memoryEnabled: boolean; memories: string[]; configured?: boolean; timezone: string;
};
export type SageReply = { text: string; language: "EN" | "HI"; pending?: { id: string; label: string }; changed: boolean; resetContext?: boolean };
export type SageSpokenReply = SageReply & { audio?: string | null };
export type SageVoiceTurn = { transcript: string; reply: SageReply; audio: string | null };
export type SageRoutine = { id: string; text: string; time: string; daysOfWeek: number[]; timezone: string; nextDueAt: string };
const base = "/voice/sage";

async function binary(path: string, body: BodyInit, contentType: string, retried = false, signal?: AbortSignal): Promise<Response> {
  const token = tokenStore.getAccessToken();
  const response = await fetch(`${API_BASE_URL}${base}${path}`, {
    method: "POST", headers: { "Content-Type": contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body, signal,
  });
  if (response.status === 401 && !retried && await tryRefresh()) return binary(path, body, contentType, true, signal);
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    throw new ApiClientError(response.status, json?.error ?? { code: "SERVICE_UNAVAILABLE", message: "Voice is unavailable. You can type instead." });
  }
  return response;
}
export type SageStreamEvent =
  | { type: "transcript"; text: string }
  | { type: "reply"; reply: SageReply }
  | { type: "audio"; audio: string }
  | { type: "done" }
  | { type: "error"; message: string };

/** Streamed turn: events arrive as soon as the server has them (NDJSON). */
async function stream(sessionId: string, requestId: string, input: Blob | string, onEvent: (e: SageStreamEvent) => void, signal?: AbortSignal) {
  const query = new URLSearchParams({ sessionId, requestId });
  const res = typeof input === "string"
    ? await binary(`/stream?${query}`, JSON.stringify({ text: input }), "application/json", false, signal)
    : await binary(`/stream?${query}`, input, "audio/wav", false, signal);
  const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as SageStreamEvent);
    }
    if (done) break;
  }
}

export const SageApi = {
  stream,
  preferences: () => apiClient.get<SagePreferences>(`${base}/preferences`),
  savePreferences: (p: SagePreferences) => {
    const { language, mode, speechRate, checkInTimes, quietStart, quietEnd, memoryEnabled } = p;
    return apiClient.put<SagePreferences>(`${base}/preferences`, { language, mode, speechRate, checkInTimes, quietStart, quietEnd, memoryEnabled });
  },
  clearMemory: () => apiClient.delete(`${base}/memory`),
  start: () => apiClient.post<{ id: string; expiresAt: string }>(`${base}/sessions`),
  end: (id: string) => apiClient.delete(`${base}/sessions/${id}`),
  turn: (sessionId: string, requestId: string, text: string, speak = false) => apiClient.post<SageSpokenReply>(`${base}/turn`, { sessionId, requestId, text, ...(speak ? { speak } : {}) }),
  voiceTurn: async (sessionId: string, requestId: string, audio: Blob, signal?: AbortSignal): Promise<SageVoiceTurn> => {
    const res = await binary(`/voice-turn?${new URLSearchParams({ sessionId, requestId })}`, audio, "audio/wav", false, signal);
    return ((await res.json()) as { data: SageVoiceTurn }).data;
  },
  confirm: (sessionId: string, requestId: string, actionId: string, confirmed: boolean) => apiClient.post<SageSpokenReply>(`${base}/confirm`, { sessionId, requestId, actionId, confirmed }),
  transcribe: async (audio: Blob, signal?: AbortSignal): Promise<string> => {
    const res = await binary("/transcribe", audio, "audio/wav", false, signal);
    return ((await res.json()) as { data: { text: string } }).data.text;
  },
  speech: async (sessionId: string, requestId: string, signal?: AbortSignal) => (await binary("/speech", JSON.stringify({ sessionId, requestId }), "application/json", false, signal)).blob(),
  notificationSpeech: async (notificationId: string, signal?: AbortSignal) => (await binary("/notification-speech", JSON.stringify({ notificationId }), "application/json", false, signal)).blob(),
  routines: () => apiClient.get<SageRoutine[]>(`${base}/routines`),
  cancelRoutine: (id: string) => apiClient.delete(`${base}/routines/${id}`),
};
