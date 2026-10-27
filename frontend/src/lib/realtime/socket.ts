import { io, type Socket } from "socket.io-client";
import { tokenStore } from "../auth/tokenStore";
import { tryRefresh } from "../api/client";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "http://localhost:4000";

export type RealtimeStatus = "connecting" | "live" | "reconnecting" | "offline";

let socket: Socket | null = null;
let status: RealtimeStatus = "offline";
const listeners = new Set<(s: RealtimeStatus) => void>();

function setStatus(next: RealtimeStatus) {
  status = next;
  for (const l of listeners) l(next);
}

export function getRealtimeStatus(): RealtimeStatus {
  return status;
}

export function subscribeRealtimeStatus(listener: (s: RealtimeStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Single shared Socket.IO connection for application events (alert.*,
 * notification.created, device.*, telemetry.updated, delivery.updated). The
 * server only sends events the user is entitled to (consent-filtered rooms).
 *
 * The access token is read on every (re)connect. When the server rejects or
 * drops the connection because the token expired, we refresh and reconnect.
 * Screens should still fetch over REST on mount — realtime only triggers refreshes.
 */
export function getSocket(): Socket | null {
  if (!tokenStore.getAccessToken() && !tokenStore.getRefreshToken()) return null;
  if (socket) return socket;

  setStatus("connecting");
  socket = io(WS_URL, {
    auth: (cb) => cb({ token: tokenStore.getAccessToken() }),
    transports: ["websocket", "polling"],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
  });

  socket.on("connect", () => setStatus("live"));
  socket.io.on("reconnect_attempt", () => setStatus("reconnecting"));
  socket.on("disconnect", async (reason) => {
    setStatus("reconnecting");
    // Server-initiated disconnects (token expiry, revoked access) do not auto-reconnect.
    if (reason === "io server disconnect") {
      if (await tryRefresh()) socket?.connect();
      else setStatus("offline");
    }
  });
  socket.on("connect_error", async (err) => {
    setStatus("reconnecting");
    if (/expired|Invalid|Authentication required/i.test(err.message)) {
      if (await tryRefresh()) socket?.connect();
      else setStatus("offline");
    }
  });

  return socket;
}

export function disconnectSocket() {
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  setStatus("offline");
}
