/**
 * Cart routes.
 * Customer cart routes require login but do not grant admin capabilities.
 */
import { Router } from "express";
import { CartController } from "../controllers/cart.controller.js";
import { AUTH_ROLES } from "../config/auth.config.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import {
  validateAddCartItemRequest,
  validateAddCartItemsBundleRequest,
  validateBulkDeleteCartItemsRequest,
  validateCheckoutRequest,
  validateCartSelectionRequest,
  validateUpdateCartItemRequest
} from "../validators/cart.validator.js";

const router = Router();
const cartController = new CartController();

router.use(authenticate, authorizeRoles(AUTH_ROLES.CUSTOMER));

router.get("/", cartController.show);
router.get("/store-credit", cartController.storeCredit);
router.post("/items/bundle", validateRequest(validateAddCartItemsBundleRequest), cartController.addItems);
router.post("/items", validateRequest(validateAddCartItemRequest), cartController.addItem);
router.post("/checkout", validateRequest(validateCheckoutRequest), cartController.checkout);
router.patch("/items/select-all", validateRequest(validateCartSelectionRequest), cartController.selectAll);
router.delete("/items", validateRequest(validateBulkDeleteCartItemsRequest), cartController.deleteItems);
router.patch("/items/:itemId", validateRequest(validateUpdateCartItemRequest), cartController.updateItem);
router.delete("/items/:itemId", cartController.deleteItem);
router.patch("/items/:itemId/select", validateRequest(validateCartSelectionRequest), cartController.selectItem);

export default router;
