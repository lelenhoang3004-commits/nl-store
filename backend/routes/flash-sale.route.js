import { Router } from "express";
import { FlashSaleController } from "../controllers/flash-sale.controller.js";
import { validateRequest } from "../middleware/validate-request.middleware.js";
import { validateFlashSaleId } from "../validators/flash-sale.validator.js";
const router=Router(),controller=new FlashSaleController();
router.get("/flash-sales",controller.publicList);
router.get("/flash-sales/:id/products",validateRequest(validateFlashSaleId),controller.publicProducts);
export default router;
