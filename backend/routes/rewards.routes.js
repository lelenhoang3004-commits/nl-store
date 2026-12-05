import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { RewardsController } from "../controllers/rewards.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";

const router = Router();
const controller = new RewardsController();
router.use(authenticate, authorize({ roles: [AUTH_ROLES.CUSTOMER] }));
router.get("/tier", controller.customerTier);
router.get("/me", controller.customerWallet);
router.get("/checkout-options", controller.checkoutPreview);
router.put("/birthday", controller.saveBirthday);
export default router;
