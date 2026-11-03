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
  deviceEventState: asyncHandler(async (req, res) => {
    const seq = Number.parseInt(req.params.seq as string, 10);
    if (!Number.isFinite(seq) || seq < 0) {
      res.status(400).type("text/plain").send("state=unknown\n");
      return;
    }
    const text = await EmergencySettingsService.deviceEventState(req.params.deviceIdentifier as string, seq, req.header("x-device-key") ?? undefined);
    res.type("text/plain").set("Cache-Control", "no-store").send(text);
  }),
};
