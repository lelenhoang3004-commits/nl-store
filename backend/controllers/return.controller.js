import { BaseController } from "./base.controller.js";
import { ReturnService } from "../services/return.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class ReturnController extends BaseController {
  constructor(service = new ReturnService()) { super(); this.service = service; }
  eligibility = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.customerEligibility(req.params.orderId, req.user.id), "Return eligibility loaded."));
  customerList = asyncHandler(async (req, res) => this.sendSuccess(res, { requests: await this.service.customerList(req.params.orderId, req.user.id) }, "Return requests loaded."));
  customerRequests = asyncHandler(async (req, res) => this.sendSuccess(res, { requests: await this.service.customerRequests(req.user.id) }, "Return requests loaded."));
  customerStoreCredit = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.customerStoreCredit(req.user.id), "Store credit loaded."));
  customerDetail = asyncHandler(async (req, res) => this.sendSuccess(res, { request: await this.service.customerDetail(req.params.requestId, req.user.id) }, "Return request loaded."));
  catalog = asyncHandler(async (req, res) => this.sendSuccess(res, { items: await this.service.exchangeCatalog(req.query) }, "Exchange catalog loaded."));
  create = asyncHandler(async (req, res) => this.sendSuccess(res, { request: await this.service.createRequest(req.user.id, req.body, req.files || [], req.user) }, "Return request submitted.", 201));
  dashboard = asyncHandler(async (req, res) => this.sendSuccess(res, { stats: await this.service.adminDashboard() }, "Return dashboard loaded."));
  adminShippers = asyncHandler(async (req, res) => this.sendSuccess(res, { items: await this.service.adminShippers(req.query) }, "Available shippers loaded."));
  adminList = asyncHandler(async (req, res) => {
    const result = await this.service.adminList(req.query);
    return this.sendSuccess(res, result, "Return requests loaded.", 200, { pagination: result.pagination });
  });
  adminDetail = asyncHandler(async (req, res) => this.sendSuccess(res, { request: await this.service.adminDetail(req.params.requestId) }, "Return request loaded."));
  decide = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.decide(req.params.requestId, req.body, req.user), "Return request reviewed."));
  assignPickup = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.assignPickup(req.params.requestId, req.body, req.user), "Return pickup assigned."));
  inspect = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.inspectReturn(req.params.requestId, req.body, req.user), "Returned items inspected."));
  confirmExchangePayment = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.confirmExchangePayment(req.params.requestId, req.body, req.user), "Exchange difference payment confirmed."));
  prepareRefund = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.prepareRefund(req.params.requestId, req.body, req.user), "Refund prepared; payment is not yet confirmed.", 201));
  completeRefund = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.completeRefund(req.params.refundId, req.body, req.user, req.file), "Refund payment confirmed."));
  assignExchangeDelivery = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.assignExchangeDelivery(req.params.requestId, req.body, req.user), "Replacement delivery assigned."));
  receiveExchangeReturn = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.receiveExchangeReturn(req.params.taskId, req.user), "Undelivered replacement returned to stock."));
  shipperTasks = asyncHandler(async (req, res) => this.sendSuccess(res, { tasks: await this.service.shipperTasks(req.user.id) }, "Return tasks loaded."));
  updateShipperTask = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.updateShipperTask(req.params.taskId, req.body, req.user), "Return task updated."));
  uploadShipperProof = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.uploadShipperProof(req.params.taskId, req.file, req.user), "Return handoff evidence uploaded."));
}
