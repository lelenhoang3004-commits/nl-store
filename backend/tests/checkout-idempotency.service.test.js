import test from "node:test";
import assert from "node:assert/strict";
import { CartService } from "../services/cart.service.js";

const idempotencyKey = "12345678-1234-4234-8234-123456789012";

function buildCheckoutService({ stockResult = { stock: 2, name: "QA item" } } = {}) {
  const records = new Map();
  const calls = { orders: 0, paymentTransactions: 0, stockUpdates: 0, notifications: 0, idempotencyCompleted: 0 };
  const order = {
    toJSON: () => ({ id: 501, orderCode: "ORD-QA-501", customerId: 9, paymentMethod: "cod", grandTotal: 280000 })
  };
  const repository = {
    async findProductForUpdate() {
      return { id: 11, name: "QA item", sku: "QA-11", status: "active", stock: 3, price: 250000, salePrice: null, thumbnailUrl: "/qa.webp", galleryUrls: [] };
    },
    async countActiveVariantsForProduct() { return 0; },
    async createOrder() { calls.orders += 1; return 501; },
    async createOrderDetails() {},
    async addOrderHistory() {},
    async createPaymentTransaction() { calls.paymentTransactions += 1; return 601; },
    async addPaymentHistory() {},
    async updateProductInventory() { calls.stockUpdates += 1; return stockResult; },
    async findOrderById() { return order; },
    async findActiveCartByUserId() { return { toJSON: () => ({ items: [], totalQuantity: 0, subtotal: 0 }) }; }
  };
  const idempotencyRepository = {
    async claim(actorScope, key, requestHash) {
      const recordKey = `${actorScope}:${key}`;
      if (records.has(recordKey)) throw Object.assign(new Error("Duplicate idempotency key"), { code: "ER_DUP_ENTRY", errno: 1062 });
      records.set(recordKey, { actor_scope: actorScope, idempotency_key: key, request_hash: requestHash, response_json: null, order_id: null });
    },
    async complete(actorScope, key, requestHash, result, _connection, ids) {
      calls.idempotencyCompleted += 1;
      records.set(`${actorScope}:${key}`, {
        actor_scope: actorScope,
        idempotency_key: key,
        request_hash: requestHash,
        response_json: result,
        order_id: ids.orderId,
        payment_transaction_id: ids.paymentTransactionId
      });
    },
    async find(actorScope, key) { return records.get(`${actorScope}:${key}`) || null; }
  };
  const service = new CartService(
    repository,
    { async updateInventory() { return true; } },
    {},
    { async notifyAdmin() { calls.notifications += 1; } },
    idempotencyRepository,
    async (callback) => callback({})
  );
  return { service, calls };
}

const checkoutPayload = {
  checkoutMode: "buy_now",
  items: [{ product_id: 11, quantity: 1 }],
  customerName: "QA shopper",
  customerEmail: "qa@example.invalid",
  customerPhone: "0900000000",
  shippingAddress: { detail_address: "QA address", province_name: "QA city", ward_name: "QA ward", full_address: "QA address" },
  paymentMethod: "cod"
};

test("same checkout idempotency key replays the original order without repeating side effects", async () => {
  const { service, calls } = buildCheckoutService();
  const first = await service.checkout(9, checkoutPayload, idempotencyKey);
  const replay = await service.checkout(9, checkoutPayload, idempotencyKey);

  assert.equal(first.idempotentReplay, false);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.order.id, first.order.id);
  assert.equal(calls.orders, 1);
  assert.equal(calls.paymentTransactions, 1);
  assert.equal(calls.stockUpdates, 1);
  assert.equal(calls.notifications, 3);
});

test("reusing an idempotency key with changed checkout details returns conflict", async () => {
  const { service, calls } = buildCheckoutService();
  await service.checkout(9, checkoutPayload, idempotencyKey);

  await assert.rejects(
    service.checkout(9, { ...checkoutPayload, customerPhone: "0911111111" }, idempotencyKey),
    { code: "IDEMPOTENCY_KEY_REUSED", statusCode: 409 }
  );
  assert.equal(calls.orders, 1);
  assert.equal(calls.stockUpdates, 1);
});

test("failed conditional product stock decrement aborts checkout before committing idempotency result", async () => {
  const { service, calls } = buildCheckoutService({ stockResult: null });
  await assert.rejects(
    service.checkout(9, checkoutPayload, idempotencyKey),
    { code: "CART_STOCK_EXCEEDED", statusCode: 409 }
  );
  assert.equal(calls.stockUpdates, 1);
  assert.equal(calls.idempotencyCompleted, 0);
});
