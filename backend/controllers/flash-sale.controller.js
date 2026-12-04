import { BaseController } from "./base.controller.js";
import { FlashSaleService } from "../services/flash-sale.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";
export class FlashSaleController extends BaseController {
  constructor(service = new FlashSaleService()) { super(); this.service = service; }
  publicList = asyncHandler(async (_req, res) => this.sendSuccess(res, { campaigns: await this.service.listPublic() }, "Flash sales retrieved."));
  publicProducts = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.listPublicProducts(req.params.id, req.query), "Flash sale products retrieved."));
  productVariants = asyncHandler(async (req, res) => this.sendSuccess(res, { items: await this.service.listProductVariants(req.params.productId) }, "Product variants retrieved."));
  adminList = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.listAdmin(req.query), "Flash sales retrieved."));
  show = asyncHandler(async (req, res) => this.sendSuccess(res, { campaign: await this.service.getAdmin(req.params.id) }, "Flash sale retrieved."));
  create = asyncHandler(async (req, res) => this.sendSuccess(res, { campaign: await this.service.save(req.body, req.user) }, "Flash sale created.", 201));
  update = asyncHandler(async (req, res) => this.sendSuccess(res, { campaign: await this.service.save(req.body, req.user, req.params.id) }, "Flash sale updated."));
  status = asyncHandler(async (req, res) => this.sendSuccess(res, { campaign: await this.service.updateStatus(req.params.id, req.body.status, req.user) }, "Flash sale status updated."));
}
