import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { AdminAuditLogController } from "../controllers/admin-audit-log.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateAuditQuery } from "../validators/admin-audit-log.validator.js";

const router = Router(); const controller = new AdminAuditLogController();
router.use(authenticate, authorize({ roles: [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF], permissions: [AUTH_PERMISSIONS.AUDIT_VIEW] }));
router.get("/summary", validateRequest(validateAuditQuery), controller.summary);
router.get("/export", validateRequest(validateAuditQuery), controller.export);
router.get("/", validateRequest(validateAuditQuery), controller.list);
export default router;
