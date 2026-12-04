import { BaseController } from "./base.controller.js";
import { AdminReportsService } from "../services/admin-reports.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminReportsController extends BaseController {
  constructor(service = new AdminReportsService()) { super(); this.service = service; }
  report = asyncHandler(async (request, response) => this.sendSuccess(response, await this.service.getReport(request.query), "Business report retrieved successfully."));
}
