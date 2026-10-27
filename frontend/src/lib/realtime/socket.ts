import { io, type Socket } from "socket.io-client";
import { tokenStore } from "../auth/tokenStore";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "http://localhost:4000";

let socket: Socket | null = null;

/**
 * Real-time application event connection (docs/06 §5, §12).
 * Delivers alert.*, notification.created, device.*, and telemetry.updated
 * events for elders the authenticated user is authorized to watch. This is
 * strictly an application-event channel — never a direct ThingSpeak stream.
 */
export function getSocket(): Socket | null {
  const token = tokenStore.getAccessToken();
  if (!token) return null;

  if (!socket) {
    socket = io(WS_URL, { auth: { token }, autoConnect: true, transports: ["websocket", "polling"] });
  } else if (socket.auth && (socket.auth as { token?: string }).token !== token) {
    socket.auth = { token };
    socket.connect();
  }

  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
