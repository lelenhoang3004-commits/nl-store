import { BaseController } from "./base.controller.js";
import { CustomerAddressService } from "../services/customer-address.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class CustomerAddressController extends BaseController {
  constructor(service = new CustomerAddressService()) {
    super();
    this.service = service;
  }

  index = asyncHandler(async (request, response) => {
    const result = await this.service.list(request.user.id);
    return this.sendSuccess(response, result, "Customer addresses retrieved successfully.");
  });

  store = asyncHandler(async (request, response) => {
    const result = await this.service.create(request.user.id, request.body);
    return this.sendSuccess(response, result, "Customer address created successfully.", 201);
  });

  update = asyncHandler(async (request, response) => {
    const result = await this.service.update(request.user.id, request.params.addressId, request.body);
    return this.sendSuccess(response, result, "Customer address updated successfully.");
  });

  setDefault = asyncHandler(async (request, response) => {
    const result = await this.service.setDefault(request.user.id, request.params.addressId);
    return this.sendSuccess(response, result, "Default customer address updated successfully.");
  });

  destroy = asyncHandler(async (request, response) => {
    const result = await this.service.delete(request.user.id, request.params.addressId);
    return this.sendSuccess(response, result, "Customer address deleted successfully.");
  });
}
