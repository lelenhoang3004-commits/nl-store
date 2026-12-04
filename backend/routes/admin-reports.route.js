import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { AdminReportsController } from "../controllers/admin-reports.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateAdminReportsRequest } from "../validators/admin-reports.validator.js";

const router = Router();
const controller = new AdminReportsController();
const view = authorize({ roles: [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF], permissions: [AUTH_PERMISSIONS.DASHBOARD_VIEW] });

router.use(authenticate, view);
router.get("/", validateRequest(validateAdminReportsRequest), controller.report);

export default router;
