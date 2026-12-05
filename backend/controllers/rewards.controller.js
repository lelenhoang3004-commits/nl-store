import { RewardsService } from "../services/rewards.service.js";
import { BaseController } from "./base.controller.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class RewardsController extends BaseController {
  constructor(service = new RewardsService()) { super(); this.service = service; }
  customerTier = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.customerTier(req.user.id), "Rewards tier retrieved."));
  customerWallet = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.customerWallet(req.user.id, req.query), "Rewards wallet retrieved."));
  checkoutPreview = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.previewCheckout(req.user.id, req.query.eligibleMerchandiseAmount, req.query.requestedPoints), "Rewards checkout options retrieved."));
  saveBirthday = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.saveBirthday(req.user.id, req.body), "Rewards birthday preference saved."));
  adminDashboard = asyncHandler(async (_req, res) => this.sendSuccess(res, await this.service.adminDashboard(), "Rewards dashboard retrieved."));
  adminMembers = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminListMembers(req.query), "Rewards members retrieved."));
  adminMember = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminMemberDetail(req.params.userId), "Rewards member retrieved."));
  adminAdjust = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminAdjustPoints(req.params.userId, req.body, req.user), "Rewards points adjusted."));
  adminIssue = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminIssuePoints(req.params.userId, req.body, req.user), "Rewards points issued."));
  adminIssueBulk = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminIssuePointsBulk(req.body, req.user), "Rewards points issued to customers."));
  adminUpdatePolicy = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminUpdatePolicy(req.body, req.user), "Rewards policy updated."));
  adminSetTierVouchers = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adminSetTierVouchers(req.params.tierCode, req.body, req.user), "Tier vouchers updated."));
}
