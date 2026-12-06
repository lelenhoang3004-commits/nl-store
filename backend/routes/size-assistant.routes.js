import { Router } from "express";
import { SizeAssistantController } from "../controllers/size-assistant.controller.js";
import { authenticate } from "../middleware/authentication.middleware.js";
import { requireCustomerSession } from "../middleware/customer-session.middleware.js";

const router = Router();
const controller = new SizeAssistantController();

router.get("/products/:productId/chart", controller.productChart);
router.get("/products/:productId/recommendation", authenticate, requireCustomerSession, controller.recommend);
router.get("/profiles", authenticate, requireCustomerSession, controller.listProfiles);
router.post("/profiles", authenticate, requireCustomerSession, controller.createProfile);
router.put("/profiles/:profileId", authenticate, requireCustomerSession, controller.updateProfile);
router.delete("/profiles/:profileId", authenticate, requireCustomerSession, controller.deleteProfile);

export default router;
