import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "../db/prisma";

/**
 * Authentication middleware (docs/10 §17).
 * Extracts and validates the bearer token, then attaches the authenticated
 * user context to the request. Does not perform authorization checks.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      throw AppError.unauthorized();
    }

    const token = header.slice("Bearer ".length);
    const payload = verifyAccessToken(token);

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== "ACTIVE" || user.deletedAt) {
      throw AppError.unauthorized("Account is not active.");
    }

    req.auth = { userId: user.id, role: user.role, email: user.email };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(AppError.unauthorized("Invalid or expired session."));
  }
}

/** Attaches the user context if a valid token is present, but never rejects the request. */
export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return next();

  try {
    const payload = verifyAccessToken(header.slice("Bearer ".length));
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (user && user.status === "ACTIVE") {
      req.auth = { userId: user.id, role: user.role, email: user.email };
    }
  } catch {
    // Ignore invalid tokens on optional auth routes.
  }
  next();
}
