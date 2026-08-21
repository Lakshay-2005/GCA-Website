import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AuthService } from "../services/auth.service";
import { AppError } from "../errors/AppError";
import { prisma } from "../db/prisma";
import { toPublicUser } from "../services/auth.service";

export const AuthController = {
  register: asyncHandler(async (req: Request, res: Response) => {
    const result = await AuthService.register(req.body);
    sendSuccess(res, result, 201);
  }),

  login: asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;
    const result = await AuthService.login(email, password);
    sendSuccess(res, result);
  }),

  refresh: asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    const result = await AuthService.refresh(refreshToken);
    sendSuccess(res, result);
  }),

  logout: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    await AuthService.logout(req.body?.refreshToken, req.auth.userId);
    sendSuccess(res, { loggedOut: true });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await AuthService.me(req.auth.userId);
    sendSuccess(res, user);
  }),

  updateMe: asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw AppError.unauthorized();
    const user = await prisma.user.update({ where: { id: req.auth.userId }, data: req.body });
    sendSuccess(res, toPublicUser(user));
  }),

  forgotPassword: asyncHandler(async (req: Request, res: Response) => {
    await AuthService.forgotPassword(req.body.email);
    // Always the same response, regardless of whether the account exists (docs/13 §7).
    sendSuccess(res, { message: "If an account with that email exists, a reset link has been sent." });
  }),

  resetPassword: asyncHandler(async (req: Request, res: Response) => {
    await AuthService.resetPassword(req.body.token, req.body.password);
    sendSuccess(res, { reset: true });
  }),
};
