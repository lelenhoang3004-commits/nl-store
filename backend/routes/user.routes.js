/**
 * User routes.
 * This REST module manages users, profile, avatar, role, permission, and address data without Dashboard logic.
 */
import { Router } from "express";
import { AUTH_PERMISSIONS } from "../config/auth.config.js";
import { UserController } from "../controllers/user.controller.js";
import { CustomerAddressController } from "../controllers/customer-address.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorizePermissions } from "../middleware/permission.middleware.js";
import { handleUploadError, uploadImage } from "../middleware/upload.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import {
  validateCreateUserRequest,
  validateChangePasswordRequest,
  validatePaymentMethodRequest,
  validateProfileUpdateRequest,
  validateSetPasswordRequest,
  validateUpdateUserRequest,
  validateUserIdRequest,
  validateUserListRequest
} from "../validators/user.validator.js";
import {
  validateCustomerAddressIdRequest,
  validateCustomerAddressRequest
} from "../validators/customer-address.validator.js";

const router = Router();
const userController = new UserController();
const customerAddressController = new CustomerAddressController();

router.use(authenticate);

router.get("/profile", userController.profile);
router.put("/profile", validateRequest(validateProfileUpdateRequest), userController.updateProfile);
router.patch("/profile", validateRequest(validateProfileUpdateRequest), userController.updateProfile);
router.get("/profile/addresses", customerAddressController.index);
router.post("/profile/addresses", validateRequest(validateCustomerAddressRequest), customerAddressController.store);
router.put("/profile/addresses/:addressId", validateRequest(validateCustomerAddressIdRequest), validateRequest(validateCustomerAddressRequest), customerAddressController.update);
router.patch("/profile/addresses/:addressId/default", validateRequest(validateCustomerAddressIdRequest), customerAddressController.setDefault);
router.delete("/profile/addresses/:addressId", validateRequest(validateCustomerAddressIdRequest), customerAddressController.destroy);
router.post("/profile/avatar", uploadImage.single("avatar"), handleUploadError, userController.uploadAvatar);
router.put("/profile/password", validateRequest(validateChangePasswordRequest), userController.changePassword);
router.post("/profile/set-password", validateRequest(validateSetPasswordRequest), userController.setPassword);
router.get("/profile/social-connections", userController.socialConnections);
router.post("/profile/social-connections/:provider/link-intent", userController.socialLinkIntent);
router.delete("/profile/social-connections/:provider", userController.unlinkSocialConnection);
router.get("/profile/payment-methods", userController.paymentMethods);
router.post("/profile/payment-methods", validateRequest(validatePaymentMethodRequest), userController.storePaymentMethod);
router.put("/profile/payment-methods/:id", validateRequest(validatePaymentMethodRequest), userController.updatePaymentMethod);
router.patch("/profile/payment-methods/:id/default", validateRequest(validateUserIdRequest), userController.setDefaultPaymentMethod);
router.delete("/profile/payment-methods/:id", validateRequest(validateUserIdRequest), userController.deletePaymentMethod);

router.get(
  "/",
  authorizePermissions(AUTH_PERMISSIONS.USER_VIEW),
  validateRequest(validateUserListRequest),
  userController.index
);

router.get(
  "/:id",
  authorizePermissions(AUTH_PERMISSIONS.USER_VIEW),
  validateRequest(validateUserIdRequest),
  userController.show
);

router.post(
  "/",
  authorizePermissions(AUTH_PERMISSIONS.USER_MANAGE),
  validateRequest(validateCreateUserRequest),
  userController.store
);

router.put(
  "/:id",
  authorizePermissions(AUTH_PERMISSIONS.USER_MANAGE),
  validateRequest(validateUpdateUserRequest),
  userController.update
);

router.delete(
  "/:id",
  authorizePermissions(AUTH_PERMISSIONS.USER_MANAGE),
  validateRequest(validateUserIdRequest),
  userController.destroy
);

export default router;
