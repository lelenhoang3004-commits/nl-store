import { Router } from "express";
import { AuthController } from "../controllers/auth.controller.js";
import { ShipperController } from "../controllers/shipper.controller.js";
import { authenticateShipper } from "../middleware/authentication.middleware.js";
import { authRateLimiter } from "../middleware/rate-limit.middleware.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateLoginRequest } from "../validators/auth.validator.js";
import { validateShipmentIdRequest } from "../validators/admin-shipping.validator.js";
import { createValidationError, createValidationResult } from "../validators/base.validator.js";
import { uploadRateLimiter } from "../middleware/rate-limit.middleware.js";
import { handleUploadError, uploadImage, validateUploadedImages } from "../middleware/upload.middleware.js";

const router = Router(); const auth = new AuthController(); const controller = new ShipperController();
router.post("/auth/login", authRateLimiter, validateRequest(validateLoginRequest), auth.shipperLogin);
router.post("/auth/refresh", authRateLimiter, auth.shipperRefresh);
router.post("/auth/logout", auth.shipperLogout);
router.get("/auth/me", authenticateShipper, auth.me);
router.use(authenticateShipper);
router.get("/dashboard", controller.dashboard);
router.get("/shipments", controller.shipments);
router.get("/shipments/:id", validateRequest(validateShipmentIdRequest), controller.shipment);
router.patch("/shipments/:id/status", validateRequest(validateShipmentIdRequest), validateRequest(validateStatusRequest), controller.update);
router.post("/shipments/:id/cod", validateRequest(validateShipmentIdRequest), validateRequest(validateCodRequest), controller.collectCod);
router.post("/shipments/:id/proof", validateRequest(validateShipmentIdRequest), uploadRateLimiter, uploadImage.fields([{ name: "image", maxCount: 1 }]), validateUploadedImages, handleUploadError, controller.proof);
export default router;

function validateStatusRequest({ body = {} }) {
  const errors = [];
  if (!["accepted", "picked_up", "in_transit", "delivered", "failed"].includes(String(body.status || ""))) errors.push(createValidationError("status", "Shipment status is invalid.", "body", "INVALID_SHIPPING_REQUEST"));
  if (body.reason && String(body.reason).length > 500) errors.push(createValidationError("reason", "Reason is too long.", "body", "INVALID_SHIPPING_REQUEST"));
  if (body.status === "failed" && String(body.reason || "").trim().length < 5) errors.push(createValidationError("reason", "Failure reason is required.", "body", "INVALID_SHIPPING_REQUEST"));
  if (body.proofImageUrl && String(body.proofImageUrl).length > 1000) errors.push(createValidationError("proofImageUrl", "Proof image URL is too long.", "body", "INVALID_SHIPPING_REQUEST"));
  return createValidationResult(errors);
}

function validateCodRequest({ body = {} }) {
  const amount = Number(body.amount);
  const errors = [];
  if (!Number.isFinite(amount) || amount < 0) errors.push(createValidationError("amount", "COD amount is invalid.", "body", "INVALID_SHIPPING_REQUEST"));
  if (body.note && String(body.note).length > 500) errors.push(createValidationError("note", "Note is too long.", "body", "INVALID_SHIPPING_REQUEST"));
  return createValidationResult(errors);
}
