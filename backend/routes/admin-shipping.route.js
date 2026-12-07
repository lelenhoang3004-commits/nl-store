import { Router } from "express";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { AdminShippingController } from "../controllers/admin-shipping.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateAssignShipmentRequest, validateCreateShipperRequest, validateReturnTaskListRequest, validateShipmentIdRequest, validateShippingListRequest, validateShipperListRequest, validateUpdateShipperRequest } from "../validators/admin-shipping.validator.js";

const router = Router(); const controller = new AdminShippingController();
const staffRoles = [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF];
const view = authorize({ roles: staffRoles, permissions: [AUTH_PERMISSIONS.SHIPPING_VIEW] });
const manage = authorize({ roles: staffRoles, permissions: [AUTH_PERMISSIONS.SHIPPING_MANAGE] });
const admin = authorizeRoles(AUTH_ROLES.ADMIN);

router.use(authenticate, authorizeRoles(...staffRoles));
router.get("/dashboard", view, controller.dashboard);
router.get("/shippers", view, validateRequest(validateShipperListRequest), controller.shippers);
router.post("/shippers", authorize({ roles: [AUTH_ROLES.ADMIN], permissions: [AUTH_PERMISSIONS.SHIPPER_MANAGE] }), validateRequest(validateCreateShipperRequest), controller.createShipper);
router.patch("/shippers/:id", authorize({ roles: [AUTH_ROLES.ADMIN], permissions: [AUTH_PERMISSIONS.SHIPPER_MANAGE] }), validateRequest(validateUpdateShipperRequest), controller.updateShipper);
router.get("/orders", view, validateRequest(validateShippingListRequest), controller.orders);
router.get("/return-tasks", view, validateRequest(validateReturnTaskListRequest), controller.returnTasks);
router.get("/return-tasks/:id", view, validateRequest(validateShipmentIdRequest), controller.returnTask);
router.get("/shipments/:id", view, validateRequest(validateShipmentIdRequest), controller.shipment);
router.post("/orders/:orderId/assign", manage, validateRequest(validateAssignShipmentRequest), controller.assign);
router.post("/shipments/:id/reconcile-cod", admin, manage, validateRequest(validateShipmentIdRequest), controller.reconcileCod);
router.post("/shipments/:id/receive-return", admin, manage, validateRequest(validateShipmentIdRequest), controller.receiveReturn);

export default router;
