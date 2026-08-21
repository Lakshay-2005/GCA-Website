import { Router } from "express";
import { ElderController } from "../../controllers/elder.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { z } from "zod";

const router = Router();
router.use(authenticate);

router.delete("/:contactId", validate({ params: z.object({ contactId: z.string().uuid() }) }), ElderController.removeTrustedContact);

export default router;
