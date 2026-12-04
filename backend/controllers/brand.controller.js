import { BaseController } from "./base.controller.js";
import { BrandService } from "../services/brand.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class BrandController extends BaseController {
  constructor(service = new BrandService()) { super(); this.service = service; }
  publicList = asyncHandler(async (_req, res) => this.sendSuccess(res, { items: await this.service.listPublic() }, "Brands retrieved."));
  publicDetail = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.publicDetail(req.params.slug, req.query), "Brand retrieved."));
  adminList = asyncHandler(async (req, res) => { const result = await this.service.listAdmin(req.query); return this.sendSuccess(res, result, "Brands retrieved.", 200, { pagination: result.pagination }); });
  create = asyncHandler(async (req, res) => this.sendSuccess(res, { brand: await this.service.create(req.body, req.user) }, "Brand created.", 201));
  update = asyncHandler(async (req, res) => this.sendSuccess(res, { brand: await this.service.update(req.params.id, req.body, req.user) }, "Brand updated."));
  status = asyncHandler(async (req, res) => this.sendSuccess(res, { brand: await this.service.setStatus(req.params.id, req.body.status, req.user) }, "Brand status updated."));
}
