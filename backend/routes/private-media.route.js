import { Router } from "express";
import { PrivateMediaController } from "../controllers/private-media.controller.js";

const router = Router();
const controller = new PrivateMediaController();

router.get("/private/:token", controller.download);

export default router;
