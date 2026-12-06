import { BaseController } from "./base.controller.js";
import { SizeAssistantService } from "../services/size-assistant.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class SizeAssistantController extends BaseController {
  constructor(service = new SizeAssistantService()) { super(); this.service = service; }

  productChart = asyncHandler(async (req, res) => this.sendSuccess(res,
    await this.service.getProductSizeChart(req.params.productId, req.query.gender), "Đã tải bảng size."));

  recommend = asyncHandler(async (req, res) => this.sendSuccess(res,
    await this.service.recommendForProduct(req.user.id, req.params.productId, req.query.profileId, req.query.color), "Đã đối chiếu số đo với bảng size."));

  listProfiles = asyncHandler(async (req, res) => this.sendSuccess(res,
    { profiles: await this.service.listMyProfiles(req.user.id) }, "Đã tải hồ sơ kích thước."));

  createProfile = asyncHandler(async (req, res) => this.sendSuccess(res,
    { profile: await this.service.createMyProfile(req.user.id, req.body) }, "Đã lưu hồ sơ kích thước.", 201));

  updateProfile = asyncHandler(async (req, res) => this.sendSuccess(res,
    { profile: await this.service.updateMyProfile(req.user.id, req.params.profileId, req.body) }, "Đã cập nhật hồ sơ kích thước."));

  deleteProfile = asyncHandler(async (req, res) => this.sendSuccess(res,
    await this.service.deleteMyProfile(req.user.id, req.params.profileId), "Đã xóa hồ sơ kích thước."));

  adminListCharts = asyncHandler(async (req, res) => this.sendSuccess(res,
    await this.service.listCharts(req.query), "Đã tải bảng size."));

  adminCreateChart = asyncHandler(async (req, res) => this.sendSuccess(res,
    { chart: await this.service.createChart(req.body, req.user.id) }, "Đã tạo bảng size.", 201));

  adminUpdateChart = asyncHandler(async (req, res) => this.sendSuccess(res,
    { chart: await this.service.updateChart(req.params.chartId, req.body, req.user.id) }, "Đã cập nhật bảng size."));

  adminUpdateChartStatus = asyncHandler(async (req, res) => this.sendSuccess(res,
    { chart: await this.service.setChartStatus(req.params.chartId, req.body?.status, req.user.id) }, "Đã cập nhật trạng thái bảng size."));
}
