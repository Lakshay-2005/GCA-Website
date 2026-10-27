import jwt from "jsonwebtoken";
import { createHash, randomUUID } from "crypto";
import { env } from "../config/env";
import type { AccessTokenPayload, RefreshTokenPayload } from "../types/domain";
import type { UserRole } from "@prisma/client";

export function signAccessToken(user: { id: string; role: UserRole; email: string }): string {
  const payload: AccessTokenPayload = { sub: user.id, role: user.role, email: user.email, type: "access" };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions["expiresIn"] });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
}

export function signRefreshToken(userId: string): { token: string; jti: string } {
  const jti = randomUUID();
  const payload: RefreshTokenPayload = { sub: userId, type: "refresh", jti };
  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as jwt.SignOptions["expiresIn"],
  });
  return { token, jti };
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
}

/** Refresh tokens are stored server-side only as a hash, never in plaintext. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
