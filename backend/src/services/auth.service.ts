import { randomBytes } from "crypto";
import { prisma } from "../db/prisma";
import { AppError } from "../errors/AppError";
import { hashPassword, needsRehash, verifyPassword } from "../utils/password";
import { hashToken, signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/jwt";
import { parseDurationMs } from "../utils/time";
import { env } from "../config/env";
import { AuditService } from "./audit.service";
import { EmailAdapter } from "../integrations/notifications/notification.adapter";
import { logger } from "../utils/logger";
import type { User } from "@prisma/client";

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const REFRESH_REUSE_GRACE_MS = 30 * 1000;

function toPublicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone,
    status: user.status,
    preferredLanguage: user.preferredLanguage,
    createdAt: user.createdAt,
  };
}

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  role: "ELDER" | "CAREGIVER" | "TRUSTED_CONTACT";
  phone?: string;
}

async function issueTokenPair(user: User) {
  const accessToken = signAccessToken(user);
  const { token: refreshToken, jti } = signRefreshToken(user.id);

  await prisma.refreshToken.create({
    data: {
      id: jti,
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_TTL)),
    },
  });

  return { accessToken, refreshToken };
}

export const AuthService = {
  async register(input: RegisterInput) {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw AppError.conflict("An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash,
          role: input.role,
          phone: input.phone,
        },
      });

      if (input.role === "ELDER") {
        await tx.elder.create({ data: { userId: created.id } });
      }

      return created;
    });

    await AuditService.record({
      actorUserId: user.id,
      action: "auth.register",
      resourceType: "User",
      resourceId: user.id,
    });

    const tokens = await issueTokenPair(user);
    return { user: toPublicUser(user), ...tokens };
  },

  async login(email: string, password: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      await AuditService.record({ action: "auth.login", resourceType: "User", result: "FAILURE", metadata: { reason: "unknown_account" } });
      throw AppError.unauthorized("Invalid email or password.");
    }

    if (user.status !== "ACTIVE") {
      await AuditService.record({ actorUserId: user.id, action: "auth.login", resourceType: "User", result: "FAILURE", metadata: { reason: "disabled" } });
      throw AppError.unauthorized("This account has been disabled.");
    }

    const validPassword = await verifyPassword(password, user.passwordHash);
    if (!validPassword) {
      await AuditService.record({ actorUserId: user.id, action: "auth.login", resourceType: "User", result: "FAILURE" });
      throw AppError.unauthorized("Invalid email or password.");
    }

    // Off the response path: the audit write never throws (it logs its own failures), and a
    // cost upgrade of the stored hash only has to happen eventually.
    void AuditService.record({ actorUserId: user.id, action: "auth.login", resourceType: "User" });
    if (needsRehash(user.passwordHash)) {
      void hashPassword(password)
        .then((passwordHash) => prisma.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash } }))
        .catch((err) => logger.warn({ err }, "Password rehash after login failed"));
    }

    const tokens = await issueTokenPair(user);
    return { user: toPublicUser(user), ...tokens };
  },

  async refresh(refreshToken: string) {
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch {
      throw AppError.unauthorized("Invalid or expired refresh token.");
    }

    const stored = await prisma.refreshToken.findUnique({ where: { id: payload.jti } });
    if (!stored || stored.tokenHash !== hashToken(refreshToken) || stored.expiresAt < new Date()) {
      throw AppError.unauthorized("Invalid or expired refresh token.");
    }
    if (stored.revokedAt) {
      // Reuse of a rotated token. A short grace window tolerates two tabs refreshing at once;
      // later reuse indicates a stolen token, so every session for the user is revoked.
      if (Date.now() - stored.revokedAt.getTime() > REFRESH_REUSE_GRACE_MS) {
        await prisma.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await AuditService.record({ actorUserId: stored.userId, action: "auth.refreshTokenReuse", resourceType: "User", resourceId: stored.userId, result: "FAILURE" });
      }
      throw AppError.unauthorized("Invalid or expired refresh token.");
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== "ACTIVE") {
      throw AppError.unauthorized("Account is not active.");
    }

    // Rotate atomically: only the request that revokes the token may issue a new pair.
    const rotated = await prisma.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (rotated.count !== 1) throw AppError.unauthorized("Invalid or expired refresh token.");
    const tokens = await issueTokenPair(user);
    return { user: toPublicUser(user), ...tokens };
  },

  async logout(refreshToken: string | undefined, userId: string) {
    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        await prisma.refreshToken.updateMany({
          where: { id: payload.jti, userId },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Token already invalid — nothing to revoke.
      }
    }
    await AuditService.record({ actorUserId: userId, action: "auth.logout", resourceType: "User", resourceId: userId });
  },

  async me(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw AppError.notFound("User not found.");
    return toPublicUser(user);
  },

  /**
   * Begins account recovery (docs/13 §7). Always resolves the same way
   * regardless of whether the email is registered, to avoid account
   * enumeration — the caller must not branch on this method's return value.
   */
  async forgotPassword(email: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== "ACTIVE") return;

    const rawToken = randomBytes(32).toString("hex");
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
    });

    await AuditService.record({ actorUserId: user.id, action: "auth.forgotPassword", resourceType: "User", resourceId: user.id });

    void EmailAdapter.send({
      recipientEmail: user.email,
      title: "Reset your GCA password",
      body: `Use this link to reset your password (valid 1 hour): /reset-password?token=${rawToken}`,
    }).catch((err) => logger.warn({ err }, "Failed to send password reset email"));
  },

  async resetPassword(rawToken: string, newPassword: string) {
    const tokenHash = hashToken(rawToken);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw AppError.validation("This password reset link is invalid or has expired.");
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.refreshToken.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);

    await AuditService.record({ actorUserId: record.userId, action: "auth.resetPassword", resourceType: "User", resourceId: record.userId });
  },
};

export { toPublicUser };
