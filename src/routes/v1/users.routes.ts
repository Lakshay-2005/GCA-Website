import { Router } from "express";
import { AuthController } from "../../controllers/auth.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { updateProfileSchema } from "../../validators/auth.schema";

const router = Router();

router.get("/me", authenticate, AuthController.me);
router.patch("/me", authenticate, validate({ body: updateProfileSchema }), AuthController.updateMe);

export default router;
