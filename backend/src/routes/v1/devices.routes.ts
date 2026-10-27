import { Router } from "express";
import { DeviceController } from "../../controllers/device.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  assignDeviceSchema,
  deviceIdParamSchema,
  registerDeviceSchema,
  setDeviceStatusSchema,
  simulateTelemetrySchema,
  updateDeviceSchema,
} from "../../validators/device.schema";

const router = Router();
router.use(authenticate);

router.get("/", DeviceController.list);
router.post("/", validate({ body: registerDeviceSchema }), DeviceController.register);
router.get("/:deviceId", validate({ params: deviceIdParamSchema }), DeviceController.get);
router.get("/:deviceId/status", validate({ params: deviceIdParamSchema }), DeviceController.status);
router.post("/:deviceId/assign", validate({ params: deviceIdParamSchema, body: assignDeviceSchema }), DeviceController.assign);
router.post("/:deviceId/unassign", validate({ params: deviceIdParamSchema }), DeviceController.unassign);
router.patch("/:deviceId", validate({ params: deviceIdParamSchema, body: updateDeviceSchema }), DeviceController.update);
router.patch("/:deviceId/status", validate({ params: deviceIdParamSchema, body: setDeviceStatusSchema }), DeviceController.setStatus);
router.delete("/:deviceId", validate({ params: deviceIdParamSchema }), DeviceController.remove);
router.post(
  "/:deviceId/simulate",
  validate({ params: deviceIdParamSchema, body: simulateTelemetrySchema }),
  DeviceController.simulate,
);

export default router;
