import { Router } from "express";
import { NotificationController } from "../../controllers/notification.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { z } from "zod";

const router = Router();
router.use(authenticate);

router.get("/", NotificationController.list);
router.patch("/:notificationId/read", validate({ params: z.object({ notificationId: z.string().uuid() }) }), NotificationController.markRead);
router.post("/read-all", NotificationController.markAllRead);

export default router;
