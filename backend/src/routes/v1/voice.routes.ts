import { Router } from "express";
import { VoiceController } from "../../controllers/voice.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { voiceProcessSchema } from "../../validators/voice.schema";
import sageRoutes from "./sage.routes";

const router = Router();
router.use(authenticate);
router.use("/sage", sageRoutes);

router.post("/process", validate({ body: voiceProcessSchema }), VoiceController.process);

export default router;
