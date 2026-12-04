import { Router } from "express";
import rateLimit from "express-rate-limit";
import { ChatbotController } from "../controllers/chatbot.controller.js";
import { optionalAuthenticate } from "../middleware/optional-authentication.middleware.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorize } from "../middleware/authorization.middleware.js";
import { AUTH_PERMISSIONS, AUTH_ROLES } from "../config/auth.config.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateChatbotAdminConfigRequest, validateChatbotMessageRequest, validateStylistRecommendationRequest } from "../validators/chatbot.validator.js";
import { ApiResponse } from "../utils/api-response.util.js";

const router = Router();
const chatbotController = new ChatbotController();

const chatbotRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler(request, response) {
    return response
      .status(429)
      .json(ApiResponse.error("Bạn gửi tin nhắn hơi nhanh. Vui lòng thử lại sau ít phút.", "CHATBOT_RATE_LIMIT_EXCEEDED", null, 429));
  }
});

router.post(
  "/stylist/recommend",
  chatbotRateLimiter,
  validateRequest(validateStylistRecommendationRequest),
  chatbotController.stylistRecommend
);

router.post(
  "/message",
  chatbotRateLimiter,
  optionalAuthenticate,
  validateRequest(validateChatbotMessageRequest),
  chatbotController.message
);

router.post(
  "/message/stream",
  chatbotRateLimiter,
  optionalAuthenticate,
  validateRequest(validateChatbotMessageRequest),
  chatbotController.stream
);

const chatbotAdminGuard = [authenticate, authorize({ roles: [AUTH_ROLES.ADMIN], permissions: [AUTH_PERMISSIONS.SETTING_MANAGE] })];
router.get("/admin/status", ...chatbotAdminGuard, chatbotController.adminStatus);
router.post("/admin/check-connection", ...chatbotAdminGuard, chatbotController.adminConnectionCheck);
router.patch("/admin/config", ...chatbotAdminGuard, validateRequest(validateChatbotAdminConfigRequest), chatbotController.adminUpdateConfig);

export default router;
