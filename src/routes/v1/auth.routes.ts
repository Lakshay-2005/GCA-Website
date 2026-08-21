import { Router } from "express";
import { AuthController } from "../../controllers/auth.controller";
import { authenticate } from "../../middleware/auth.middleware";
import { validate } from "../../middleware/validate.middleware";
import { authRateLimiter } from "../../middleware/rateLimit.middleware";
import { forgotPasswordSchema, loginSchema, refreshSchema, registerSchema, resetPasswordSchema, updateProfileSchema } from "../../validators/auth.schema";

const router = Router();

router.post("/register", authRateLimiter, validate({ body: registerSchema }), AuthController.register);
router.post("/login", authRateLimiter, validate({ body: loginSchema }), AuthController.login);
router.post("/refresh", authRateLimiter, validate({ body: refreshSchema }), AuthController.refresh);
router.post("/logout", authenticate, AuthController.logout);
router.post("/forgot-password", authRateLimiter, validate({ body: forgotPasswordSchema }), AuthController.forgotPassword);
router.post("/reset-password", authRateLimiter, validate({ body: resetPasswordSchema }), AuthController.resetPassword);
router.get("/me", authenticate, AuthController.me);
router.patch("/me", authenticate, validate({ body: updateProfileSchema }), AuthController.updateMe);

export default router;
