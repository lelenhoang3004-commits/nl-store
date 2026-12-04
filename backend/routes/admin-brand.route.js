import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { BrandController } from "../controllers/brand.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateBrandBody, validateBrandId, validateBrandList, validateBrandStatus } from "../validators/brand.validator.js";

const router = Router(); const controller = new BrandController(); const roles = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF];
const view = authorize({ roles, permissions: [AUTH_PERMISSIONS.BRAND_VIEW] });
const manage = authorize({ roles, permissions: [AUTH_PERMISSIONS.BRAND_MANAGE] });
router.use(authenticate);
router.get("/", view, validateRequest(validateBrandList), controller.adminList);
router.post("/", manage, validateRequest(validateBrandBody), controller.create);
router.patch("/:id/status", manage, validateRequest(validateBrandId), validateRequest(validateBrandStatus), controller.status);
router.patch("/:id", manage, validateRequest(validateBrandId), validateRequest(validateBrandBody), controller.update);
export default router;
