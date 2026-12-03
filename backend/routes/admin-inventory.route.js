import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { AdminInventoryController } from "../controllers/admin-inventory.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateInventoryAdjustmentRequest, validateInventoryListRequest, validateInventoryMovementListRequest } from "../validators/admin-inventory.validator.js";

const router = Router();
const controller = new AdminInventoryController();
const roles = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF];
const view = authorize({ roles, permissions: [AUTH_PERMISSIONS.INVENTORY_VIEW] });
const manage = authorize({ roles, permissions: [AUTH_PERMISSIONS.INVENTORY_MANAGE] });

router.use(authenticate);
router.get("/dashboard", view, controller.dashboard);
router.get("/items/export", view, validateRequest(validateInventoryListRequest), controller.exportItems);
router.get("/movements/export", view, validateRequest(validateInventoryMovementListRequest), controller.exportMovements);
router.get("/items", view, validateRequest(validateInventoryListRequest), controller.items);
router.get("/movements", view, validateRequest(validateInventoryMovementListRequest), controller.movements);
router.post("/movements", manage, validateRequest(validateInventoryAdjustmentRequest), controller.adjust);

export default router;
