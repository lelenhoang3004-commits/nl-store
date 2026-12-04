import { Router } from "express";
import multer from "multer";
import { AUTH_PERMISSIONS as P, AUTH_ROLES as R } from "../config/auth.config.js";
import { SupportController } from "../controllers/support.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";
import { uploadRateLimiter } from "../middleware/rate-limit.middleware.js";
import { handleUploadError } from "../middleware/upload.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import {
  validateSupportCreate,
  validateSupportId,
  validateSupportReply,
  validateSupportUpdate
} from "../validators/support.validator.js";

const router = Router();
const controller = new SupportController();
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 6 }
});

const mediaUpload = (request, response, next) => memoryUpload.array("media", 6)(request, response, (error) => {
  if (error) return handleUploadError(error, request, response, next);
  return next();
});
const customer = [authenticate, authorizeRoles(R.CUSTOMER)];

router.post("/media", authenticate, authorizeRoles(R.CUSTOMER), uploadRateLimiter, mediaUpload, controller.uploadMedia);
router.get("/admin", authenticate, authorize({ roles: [R.ADMIN, R.STAFF], permissions: [P.SUPPORT_VIEW] }), controller.adminList);
router.get("/admin/staff", authenticate, authorize({ roles: [R.ADMIN, R.STAFF], permissions: [P.SUPPORT_VIEW] }), controller.staffList);
router.get("/admin/:id", authenticate, authorize({ roles: [R.ADMIN, R.STAFF], permissions: [P.SUPPORT_VIEW] }), validateRequest(validateSupportId), controller.adminDetail);
router.post("/admin/:id/messages", authenticate, authorize({ roles: [R.ADMIN, R.STAFF], permissions: [P.SUPPORT_REPLY] }), validateRequest(validateSupportReply), controller.adminReply);
router.patch("/admin/:id", authenticate, authorize({ roles: [R.ADMIN, R.STAFF], permissions: [P.SUPPORT_MANAGE] }), validateRequest(validateSupportUpdate), controller.update);

router.get("/", ...customer, controller.customerList);
router.post("/", ...customer, validateRequest(validateSupportCreate), controller.create);
router.get("/:id", ...customer, validateRequest(validateSupportId), controller.customerDetail);
router.post("/:id/messages", ...customer, validateRequest(validateSupportReply), controller.customerReply);

export default router;
