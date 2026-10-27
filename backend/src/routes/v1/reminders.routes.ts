import { Router } from "express";
import { z } from "zod";
import { ReminderController } from "../../controllers/reminder.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";

const router = Router();
router.use(authenticate);

router.post("/:reminderId/cancel", validate({ params: z.object({ reminderId: z.string().uuid() }) }), ReminderController.cancel);

export default router;
