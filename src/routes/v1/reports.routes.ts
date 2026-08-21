import { Router } from "express";
import { ReportController } from "../../controllers/report.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { z } from "zod";

const router = Router();
router.use(authenticate);

router.get("/:reportId", validate({ params: z.object({ reportId: z.string().uuid() }) }), ReportController.get);

export default router;
