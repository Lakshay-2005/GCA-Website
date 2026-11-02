import { asyncHandler } from "../utils/asyncHandler";
import { sendSuccess } from "../utils/response";
import { EmergencySettingsService } from "../services/emergencySettings.service";

export const EmergencySettingsController = {
  get: asyncHandler(async (req, res) => sendSuccess(res, await EmergencySettingsService.get(req.auth!, req.params.elderId as string))),
  update: asyncHandler(async (req, res) => sendSuccess(res, await EmergencySettingsService.update(req.auth!, req.params.elderId as string, req.body))),
  deviceConfig: asyncHandler(async (req, res) => {
    const text = await EmergencySettingsService.deviceConfig(req.params.deviceIdentifier as string, req.header("x-device-key") ?? undefined);
    res.type("text/plain").set("Cache-Control", "no-store").send(text);
  }),
};
