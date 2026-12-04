import { Router } from "express";
import { CmsController } from "../controllers/cms.controller.js";
const router = Router(); const controller = new CmsController();
router.get("/", controller.publicList);
export default router;
