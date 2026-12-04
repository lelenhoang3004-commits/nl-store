import { Router } from "express";
import { BrandController } from "../controllers/brand.controller.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateBrandSlug } from "../validators/brand.validator.js";

const router = Router();
const controller = new BrandController();
router.get("/", controller.publicList);
router.get("/:slug", validateRequest(validateBrandSlug), controller.publicDetail);
export default router;
