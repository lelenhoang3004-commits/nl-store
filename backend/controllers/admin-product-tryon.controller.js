import { BaseController } from "./base.controller.js";
import { CmsService } from "../services/cms.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminProductTryOnController extends BaseController {
  constructor(service = new CmsService()) { super(); this.service = service; }

  stats = asyncHandler(async (_req, res) => this.sendSuccess(res,
    await this.service.getProductTryOnStats(), "Product try-on coverage retrieved."));

  list = asyncHandler(async (req, res) => this.sendSuccess(res, {
    items: await this.service.listProductTryOnAssets(req.params.productId)
  }, "Product try-on assets retrieved."));

  create = asyncHandler(async (req, res) => this.sendSuccess(res, {
    content: await this.service.saveProductTryOnAsset(req.params.productId, req.body, req.user)
  }, "Product try-on asset created.", 201));

  update = asyncHandler(async (req, res) => this.sendSuccess(res, {
    content: await this.service.saveProductTryOnAsset(req.params.productId, req.body, req.user, req.params.assetId)
  }, "Product try-on asset updated."));

  remove = asyncHandler(async (req, res) => this.sendSuccess(res, {
    content: await this.service.removeProductTryOnAsset(req.params.productId, req.params.assetId, req.user)
  }, "Product try-on asset removed."));
}
