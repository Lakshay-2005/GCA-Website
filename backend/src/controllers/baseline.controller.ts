import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { BaselineService } from "../services/baseline.service";

export const BaselineController = {
  get: asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    sendSuccess(res, await BaselineService.getBaseline(req.auth, req.params.elderId as string));
  }),
};
