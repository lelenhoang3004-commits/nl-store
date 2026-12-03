import { BaseController } from "./base.controller.js";
import { ShippingService } from "../services/shipping.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class ShipperController extends BaseController {
  constructor(service = new ShippingService()) { super(); this.service = service; }
  dashboard = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getShipperDashboard(req.user.id), "Shipper dashboard loaded."));
  shipments = asyncHandler(async (req, res) => {
    const result = await this.service.listMyShipments(req.user.id, req.query);
    return this.sendSuccess(res, result, "Assigned shipments loaded.", 200, { pagination: result.pagination });
  });
  shipment = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getMyShipment(req.params.id, req.user.id), "Shipment loaded."));
  update = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.updateMyShipment(req.params.id, req.body, req.user), "Shipment status updated."));
  collectCod = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.confirmCodCollection(req.params.id, req.body, req.user), "COD collection recorded."));
  proof = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.uploadProof(req.params.id, req.files?.image?.[0], req.user), "Delivery proof uploaded."));
}
