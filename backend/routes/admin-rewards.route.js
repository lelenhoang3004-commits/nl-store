import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { RewardsController } from "../controllers/rewards.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";

const router = Router();
const controller = new RewardsController();
const roles = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF];
const view = authorize({ roles, permissions: [AUTH_PERMISSIONS.REWARDS_VIEW] });
const manage = authorize({ roles, permissions: [AUTH_PERMISSIONS.REWARDS_MANAGE] });
router.use(authenticate);
router.get("/dashboard", view, controller.adminDashboard);
router.get("/members", view, controller.adminMembers);
router.get("/members/:userId", view, controller.adminMember);
router.post("/members/:userId/adjustments", manage, controller.adminAdjust);
router.put("/policy", manage, controller.adminUpdatePolicy);
router.put("/tiers/:tierCode/vouchers", manage, controller.adminSetTierVouchers);
export default router;
