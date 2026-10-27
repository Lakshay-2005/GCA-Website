import { Server as HttpServer } from "http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "../db/prisma";
import { env } from "../config/env";
import { logger } from "../utils/logger";

let io: SocketIOServer | null = null;

/**
 * Real-time application event layer (docs/06 §5, §12; docs/10 §16).
 * Delivers application-level events (alert.*, notification.created, device.*,
 * telemetry.updated) to authorized clients only. This is NOT a ThingSpeak
 * stream — the current wearable telemetry remains near-real-time (~20s),
 * and frontend clients must never subscribe to ThingSpeak directly.
 */
export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error("Authentication required"));

      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || user.status !== "ACTIVE") return next(new Error("Account is not active"));

      socket.data.userId = user.id;
      socket.data.role = user.role;
      next();
    } catch {
      next(new Error("Invalid or expired session"));
    }
  });

  io.on("connection", async (socket: Socket) => {
    const { userId, role } = socket.data as { userId: string; role: string };
    await socket.join(`user:${userId}`);

    const elderIds = await resolveWatchedElderIds(userId, role);
    for (const elderId of elderIds) {
      await socket.join(`elder:${elderId}`);
    }

    logger.debug({ userId, role, elderIds }, "Socket connected");
  });

  return io;
}

async function resolveWatchedElderIds(userId: string, role: string): Promise<string[]> {
  if (role === "ELDER") {
    const elder = await prisma.elder.findUnique({ where: { userId }, select: { id: true } });
    return elder ? [elder.id] : [];
  }
  if (role === "CAREGIVER") {
    const rels = await prisma.caregiverRelationship.findMany({ where: { caregiverId: userId, status: "ACTIVE" }, select: { elderId: true } });
    return rels.map((r) => r.elderId);
  }
  if (role === "TRUSTED_CONTACT") {
    const rels = await prisma.trustedContactRelationship.findMany({ where: { contactUserId: userId, status: "ACTIVE" }, select: { elderId: true } });
    return rels.map((r) => r.elderId);
  }
  return [];
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function emitToElderWatchers(elderId: string, event: string, payload: unknown) {
  io?.to(`elder:${elderId}`).emit(event, payload);
}

export function getIO(): SocketIOServer | null {
  return io;
}
