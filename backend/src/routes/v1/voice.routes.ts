import { Router } from "express";
import { VoiceController } from "../../controllers/voice.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { voiceProcessSchema } from "../../validators/voice.schema";

const router = Router();
router.use(authenticate);

router.post("/process", validate({ body: voiceProcessSchema }), VoiceController.process);

export default router;
