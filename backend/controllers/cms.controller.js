import { BaseController } from "./base.controller.js";
import { CmsService } from "../services/cms.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class CmsController extends BaseController {
  constructor(service = new CmsService()) { super(); this.service = service; }
  publicList = asyncHandler(async (req, res) => this.sendSuccess(res, { items: await this.service.getPublic({ type: req.query.type }) }, "Content retrieved."));
  adminList = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.listAdmin(req.query), "Content retrieved."));
  create = asyncHandler(async (req, res) => this.sendSuccess(res, { content: await this.service.save(req.body, req.user) }, "Content created.", 201));
  update = asyncHandler(async (req, res) => this.sendSuccess(res, { content: await this.service.save(req.body, req.user, req.params.id) }, "Content updated."));
  remove = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.remove(req.params.id, req.user), "Content deleted."));
}
