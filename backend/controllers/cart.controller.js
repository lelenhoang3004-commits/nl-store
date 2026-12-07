/**
 * Cart controller.
 * It handles customer cart reads and add-to-cart actions.
 */
import { BaseController } from "./base.controller.js";
import { CartService } from "../services/cart.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";
import { isCheckoutIdempotencyEnabled, requireIdempotencyKey } from "../utils/idempotency.util.js";
import { CustomerAddressService } from "../services/customer-address.service.js";

export class CartController extends BaseController {
  constructor(service = new CartService(), idempotencyEnabled = isCheckoutIdempotencyEnabled()) {
    super();
    this.service = service;
    this.service.addressService ||= new CustomerAddressService();
    this.idempotencyEnabled = idempotencyEnabled;
  }

  show = asyncHandler(async (request, response) => {
    const cart = await this.service.getCart(request.user.id);

    return this.sendSuccess(response, {
      cart
    }, "Cart retrieved successfully.");
  });

  storeCredit = asyncHandler(async (request, response) => {
    return this.sendSuccess(response, await this.service.getStoreCreditBalance(request.user.id), "Store credit balance loaded.");
  });

  addItem = asyncHandler(async (request, response) => {
    const cart = await this.service.addItem(request.user.id, request.body);

    return this.sendSuccess(response, {
      cart
    }, "Product added to cart.", 201);
  });

  addItems = asyncHandler(async (request, response) => {
    const cart = await this.service.addItems(request.user.id, request.body);

    return this.sendSuccess(response, { cart }, "Outfit added to cart.", 201);
  });

  updateItem = asyncHandler(async (request, response) => {
    const cart = await this.service.updateItemQuantity(request.user.id, request.params.itemId, request.body.quantity);

    return this.sendSuccess(response, {
      cart
    }, "Cart item updated successfully.");
  });

  deleteItem = asyncHandler(async (request, response) => {
    const cart = await this.service.removeItem(request.user.id, request.params.itemId);

    return this.sendSuccess(response, {
      cart
    }, "Cart item removed successfully.");
  });

  deleteItems = asyncHandler(async (request, response) => {
    const cart = await this.service.removeItems(request.user.id, request.body.itemIds);

    return this.sendSuccess(response, {
      cart
    }, "Cart items removed successfully.");
  });
  selectItem = asyncHandler(async (request, response) => {
    const cart = await this.service.updateItemSelection(request.user.id, request.params.itemId, request.body.isSelected);

    return this.sendSuccess(response, {
      cart
    }, "Cart item selection updated successfully.");
  });

  selectAll = asyncHandler(async (request, response) => {
    const cart = await this.service.updateAllSelection(request.user.id, request.body.isSelected);

    return this.sendSuccess(response, {
      cart
    }, "Cart selection updated successfully.");
  });

  checkout = asyncHandler(async (request, response) => {
    const keyHeader = request.get?.("Idempotency-Key") || request.headers?.["idempotency-key"];
    const idempotencyKey = keyHeader
      ? requireIdempotencyKey(keyHeader)
      : this.idempotencyEnabled
        ? requireIdempotencyKey(keyHeader)
        : null;
    const result = await this.service.checkout(request.user.id, request.body, idempotencyKey);
    const { idempotentReplay, ...payload } = result;

    return this.sendSuccess(response, payload, "Order placed successfully.", idempotentReplay ? 200 : 201);
  });
}
