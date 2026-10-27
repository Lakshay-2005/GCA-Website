import type { Request } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { VoiceService } from "../services/voice.service";

export const VoiceController = {
  process: asyncHandler(async (req: Request, res) => {
    if (!req.auth) throw AppError.unauthorized();
    sendSuccess(res, await VoiceService.process(req.auth, req.body));
  }),
};
