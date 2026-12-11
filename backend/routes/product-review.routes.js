import { Router } from "express";
import { AUTH_ROLES } from "../config/auth.config.js";
import { ProductReviewController } from "../controllers/product-review.controller.js";
import { authenticate, optionalAuthenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { handleUploadError } from "../middleware/upload.middleware.js";
import multer from "multer";

const router = Router();
const controller = new ProductReviewController();
const customerUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 6 } }).array("media", 6);
const admin = authorize({ roles: [AUTH_ROLES.ADMIN] });
const receiveMedia = (req, res, next) => customerUpload(req, res, (error) => error ? handleUploadError(error, req, res, next) : next());

router.get("/recent", controller.recent);
router.get("/products/:productId", optionalAuthenticate, controller.listProduct);
router.get("/eligible-products/:productId", authenticate, controller.eligibleForProduct);
router.get("/admin/stats", authenticate, admin, controller.adminStats);
router.get("/admin", authenticate, admin, controller.adminList);
router.patch("/admin/:reviewId/reply", authenticate, admin, controller.reply);
router.patch("/admin/:reviewId/moderation", authenticate, admin, controller.moderate);
router.get("/order-items/:orderDetailId", authenticate, controller.eligibility);
router.post("/ratings", authenticate, controller.rate);
router.post("/comments", authenticate, receiveMedia, controller.review);
router.put("/:reviewId/rating", authenticate, controller.updateRating);
router.put("/:reviewId/comment", authenticate, receiveMedia, controller.updateComment);
router.delete("/:reviewId/comment", authenticate, controller.removeComment);
router.post("/", authenticate, receiveMedia, controller.create);
router.put("/:reviewId", authenticate, receiveMedia, controller.update);
router.delete("/:reviewId", authenticate, controller.remove);

export default router;
