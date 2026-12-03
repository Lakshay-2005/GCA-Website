import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { AppError } from "../errors/AppError";
import { DetectorService } from "../services/detector.service";

export const DetectorController = {
  get: asyncHandler(async (req, res) => {
    if (!req.auth) throw AppError.unauthorized();
    sendSuccess(res, await DetectorService.getForCaregiver(req.auth, req.params.elderId as string));
  }),
};
