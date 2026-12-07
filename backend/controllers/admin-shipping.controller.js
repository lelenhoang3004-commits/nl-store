import { BaseController } from "./base.controller.js";
import { ShippingService } from "../services/shipping.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminShippingController extends BaseController {
  constructor(service = new ShippingService()) { super(); this.service = service; }
  dashboard = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getAdminDashboard(), "Shipping dashboard loaded."));
  shippers = asyncHandler(async (req, res) => {
    const result = await this.service.listShippers(req.query);
    return this.sendSuccess(res, result, "Shippers loaded.", 200, { pagination: result.pagination });
  });
  createShipper = asyncHandler(async (req, res) => this.sendSuccess(res, { shipper: await this.service.createShipper(req.body) }, "Shipper account created.", 201));
  updateShipper = asyncHandler(async (req, res) => this.sendSuccess(res, { shipper: await this.service.updateShipper(req.params.id, req.body) }, "Shipper account updated."));
  orders = asyncHandler(async (req, res) => {
    const result = await this.service.listAdminShipments(req.query);
    return this.sendSuccess(res, result, "Shipping orders loaded.", 200, { pagination: result.pagination });
  });
  returnTasks = asyncHandler(async (req, res) => {
    const result = await this.service.listAdminReturnTasks(req.query);
    return this.sendSuccess(res, result, "Return logistics tasks loaded.", 200, { pagination: result.pagination });
  });
  returnTask = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getAdminReturnTaskDetail(req.params.id), "Return logistics task loaded."));
  shipment = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getShipmentAdminDetail(req.params.id), "Shipment detail loaded."));
  assign = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.assign(req.params.orderId, req.body.shipperId, req.user, req.body.note)));
  reconcileCod = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.reconcileCod(req.params.id, req.user)));
  receiveReturn = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.receiveReturnedShipment(req.params.id, req.user)));
}
