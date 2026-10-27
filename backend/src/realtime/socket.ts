import { Server as HttpServer } from "http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "../db/prisma";
import { corsOrigins } from "../config/env";
import { logger } from "../utils/logger";
import { isVisibleToTrustedContact, toTrustedContactAlert } from "../services/alertView";
import type { AlertSeverity } from "@prisma/client";

let io: SocketIOServer | null = null;

/**
 * Real-time application event layer. Room model:
 *
 *   user:<userId>            notifications for that user
 *   elder:<id>:care          the elder themself + active caregivers (full alert/device/telemetry events)
 *   elder:<id>:contacts      active trusted contacts (CRITICAL/EMERGENCY alerts only, sanitized)
 *   elder:<id>:vitals        trusted contacts holding HEART_RATE consent (telemetry)
 *
 * Membership is computed from the database at connection time and recomputed
 * whenever consent or a relationship changes (`refreshUserRooms`). Sockets are
 * disconnected when their access token expires so a revoked/disabled account
 * cannot keep listening; the client reconnects with a refreshed token.
 *
 * Multi-instance note: with more than one backend instance, add the
 * @socket.io/redis-adapter (or postgres adapter) so emits reach sockets on other
 * instances — see docs/ARCHITECTURE.md "Scaling".
 */

const rooms = {
  user: (userId: string) => `user:${userId}`,
  care: (elderId: string) => `elder:${elderId}:care`,
  contacts: (elderId: string) => `elder:${elderId}:contacts`,
  vitals: (elderId: string) => `elder:${elderId}:vitals`,
};

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: { origin: corsOrigins, credentials: true },
    maxHttpBufferSize: 16 * 1024, // clients only send the handshake; keep inbound frames tiny
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error("Authentication required"));

      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || user.status !== "ACTIVE" || user.deletedAt) return next(new Error("Account is not active"));

      socket.data.userId = user.id;
      socket.data.role = user.role;
      socket.data.tokenExp = (payload as { exp?: number }).exp ?? null;
      next();
    } catch {
      next(new Error("Invalid or expired session"));
    }
  });

  io.on("connection", async (socket: Socket) => {
    const { userId, role, tokenExp } = socket.data as { userId: string; role: string; tokenExp: number | null };
    await socket.join(rooms.user(userId));
    const joined = await computeRooms(userId, role);
    if (joined.length) await socket.join(joined);

    if (tokenExp) {
      const ms = tokenExp * 1000 - Date.now();
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, ms));
      socket.on("disconnect", () => clearTimeout(timer));
    }
    logger.debug({ userId, role, rooms: joined.length }, "Socket connected");
  });

  return io;
}

/** Elder-scoped rooms a user is currently entitled to, straight from the database. */
export async function computeRooms(userId: string, role: string): Promise<string[]> {
  if (role === "ELDER") {
    const elder = await prisma.elder.findUnique({ where: { userId }, select: { id: true } });
    return elder ? [rooms.care(elder.id)] : [];
  }
  if (role === "CAREGIVER") {
    const rels = await prisma.caregiverRelationship.findMany({ where: { caregiverId: userId, status: "ACTIVE" }, select: { elderId: true } });
    return rels.map((r) => rooms.care(r.elderId));
  }
  if (role === "TRUSTED_CONTACT") {
    const rels = await prisma.trustedContactRelationship.findMany({ where: { contactUserId: userId, status: "ACTIVE" }, select: { elderId: true } });
    const elderIds = rels.map((r) => r.elderId);
    const vitals = elderIds.length
      ? await prisma.consent.findMany({
          where: { granteeUserId: userId, elderId: { in: elderIds }, category: "HEART_RATE", isGranted: true },
          select: { elderId: true },
        })
      : [];
    return [...elderIds.map(rooms.contacts), ...vitals.map((c) => rooms.vitals(c.elderId))];
  }
  return []; // Administrators never join elder rooms.
}

/**
 * Re-syncs every live socket of `userId` with their current entitlements.
 * Called after consent changes, relationship add/remove and account changes so
 * revocation takes effect immediately rather than at next reconnect.
 */
export async function refreshUserRooms(userId: string): Promise<void> {
  if (!io) return;
  const sockets = await io.in(rooms.user(userId)).fetchSockets();
  if (!sockets.length) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true, deletedAt: true } });
  if (!user || user.status !== "ACTIVE" || user.deletedAt) {
    for (const s of sockets) s.disconnect(true);
    return;
  }
  const allowed = new Set(await computeRooms(userId, user.role));
  for (const s of sockets) {
    for (const room of s.rooms) {
      if (room.startsWith("elder:") && !allowed.has(room)) s.leave(room);
    }
    s.join([...allowed]);
  }
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(rooms.user(userId)).emit(event, payload);
}

/** Alert events: full payload to the care room; sanitized CRITICAL/EMERGENCY copies to trusted contacts. */
export function emitAlertEvent(elderId: string, event: string, alert: Record<string, unknown> & { severity: AlertSeverity }) {
  if (!io) return;
  io.to(rooms.care(elderId)).emit(event, alert);
  if (isVisibleToTrustedContact(alert)) {
    io.to(rooms.vitals(elderId)).emit(event, toTrustedContactAlert(alert, { vitalsConsent: true }));
    io.to(rooms.contacts(elderId)).except(rooms.vitals(elderId)).emit(event, toTrustedContactAlert(alert, { vitalsConsent: false }));
  }
}

/** Telemetry goes to the care room and to trusted contacts with HEART_RATE consent only. */
export function emitTelemetry(elderId: string, payload: unknown) {
  io?.to([rooms.care(elderId), rooms.vitals(elderId)]).emit("telemetry.updated", payload);
}

/** Events for the elder and caregivers only (device lifecycle, delivery status, medication). */
export function emitCareEvent(elderId: string, event: string, payload: unknown) {
  io?.to(rooms.care(elderId)).emit(event, payload);
}

export const emitDeviceEvent = emitCareEvent;

export function getIO(): SocketIOServer | null {
  return io;
}

export const realtimeRooms = rooms;
