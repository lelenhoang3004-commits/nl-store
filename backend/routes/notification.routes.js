import { Router } from "express";
import { NotificationController } from "../controllers/notification.controller.js";
import { AUTH_ROLES } from "../config/auth.config.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { authorizeRoles } from "../middleware/role.middleware.js";

const router = Router();
const controller = new NotificationController();

router.use(authenticate, authorizeRoles(AUTH_ROLES.CUSTOMER));
router.use((request, response, next) => {
  request.notificationAudience = "CUSTOMER";
  next();
});
router.get("/", controller.index);
router.patch("/read-all", controller.markAllRead);
router.patch("/:id/read", controller.markRead);

export default router;
