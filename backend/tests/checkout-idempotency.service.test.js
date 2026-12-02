import test from "node:test";
import assert from "node:assert/strict";
import { CartService } from "../services/cart.service.js";
import { OrderService } from "../services/order.service.js";
import { Order } from "../models/order.model.js";
import { PaymentTransaction } from "../models/payment.model.js";
import { createCheckoutAttemptOrderCode } from "../utils/idempotency.util.js";

const idempotencyKey = "12345678-1234-4234-8234-123456789012";

function buildCheckoutService({ stockResult = { stock: 2, name: "QA item" }, idempotencyEnabled = true, addressService = null } = {}) {
  const records = new Map();
  const attemptOrders = new Map();
  const calls = { orders: 0, orderAttempts: 0, paymentTransactions: 0, stockUpdates: 0, notifications: 0, idempotencyClaims: 0, idempotencyCompleted: 0, cartReads: 0, transactionCommitted: false };
  const order = {
    toJSON: () => ({ id: 501, orderCode: "ORD-QA-501", customerId: 9, paymentMethod: "cod", grandTotal: 280000 })
  };
  const repository = {
    async findProductForUpdate() {
      return { id: 11, name: "QA item", sku: "QA-11", status: "active", stock: 3, price: 250000, salePrice: null, thumbnailUrl: "/qa.webp", galleryUrls: [] };
    },
    async countActiveVariantsForProduct() { return 0; },
    async createOrder(payload) {
      calls.orderAttempts += 1;
      if (attemptOrders.has(payload.orderCode)) {
        throw Object.assign(new Error("Duplicate order code"), { code: "ER_DUP_ENTRY", errno: 1062 });
      }
      calls.orders += 1;
      attemptOrders.set(payload.orderCode, { order: new Order({ id: 501, ...payload }), paymentTransaction: null });
      return 501;
    },
    async createOrderDetails() {},
    async addOrderHistory() {},
    async createPaymentTransaction(payload) {
      calls.paymentTransactions += 1;
      const attempt = [...attemptOrders.values()].find((record) => record.order.id === payload.orderId);
      if (attempt) attempt.paymentTransaction = new PaymentTransaction({ id: 601, ...payload });
      return 601;
    },
    async addPaymentHistory() {},
    async updateProductInventories() { calls.stockUpdates += 1; return Boolean(stockResult); },
    async findOrderById() { return order; },
    async findCheckoutAttempt(customerId, orderCode) {
      const record = attemptOrders.get(orderCode);
      return Number(record?.order.customerId) === Number(customerId) && record.paymentTransaction ? record : null;
    },
    async findActiveCartByUserId() { calls.cartReads += 1; return { toJSON: () => ({ items: [], totalQuantity: 0, subtotal: 0 }) }; }
  };
  const idempotencyRepository = {
    async claim(actorScope, key, requestHash) {
      calls.idempotencyClaims += 1;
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
    { async notifyAdminMany(payloads) { calls.notifications += payloads.length; } },
    idempotencyRepository,
    async (callback) => {
      const result = await callback({});
      calls.transactionCommitted = true;
      return result;
    },
    idempotencyEnabled,
    addressService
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
  const { service, calls } = buildCheckoutService({ idempotencyEnabled: true });
  const first = await service.checkout(9, checkoutPayload, idempotencyKey);
  const replay = await service.checkout(9, checkoutPayload, idempotencyKey);

  assert.equal(first.idempotentReplay, false);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.order.id, first.order.id);
  assert.equal(calls.orders, 1);
  assert.equal(calls.paymentTransactions, 1);
  assert.equal(calls.stockUpdates, 1);
  assert.equal(calls.notifications, 3);
  assert.equal(calls.cartReads, 0, "idempotent replay should not reload the cart after order creation");
});

test("successful checkout saves a first default address only after the order transaction commits", async () => {
  let savedAddress = null;
  let serviceCalls = 0;
  const { service, calls } = buildCheckoutService({
    addressService: {
      async ensureDefaultFromCheckout(userId, payload) {
        serviceCalls += 1;
        assert.equal(calls.transactionCommitted, true);
        savedAddress = { userId, payload };
      }
    }
  });
  const payload = {
    ...checkoutPayload,
    shippingAddress: {
      detail_address: "QA address",
      province_code: "79",
      province_name: "Ho Chi Minh",
      ward_code: "26734",
      ward_name: "Ben Nghe",
      full_address: "QA address, Ben Nghe, Ho Chi Minh"
    }
  };

  await service.checkout(9, payload, idempotencyKey);

  assert.equal(serviceCalls, 1);
  assert.equal(savedAddress.userId, 9);
  assert.equal(savedAddress.payload.shippingAddress.province_code, "79");
  assert.equal(savedAddress.payload.customerEmail, checkoutPayload.customerEmail);
});

test("reusing an idempotency key with changed checkout details returns conflict", async () => {
  const { service, calls } = buildCheckoutService({ idempotencyEnabled: true });
  await service.checkout(9, checkoutPayload, idempotencyKey);

  await assert.rejects(
    service.checkout(9, { ...checkoutPayload, customerPhone: "0911111111" }, idempotencyKey),
    { code: "IDEMPOTENCY_KEY_REUSED", statusCode: 409 }
  );
  assert.equal(calls.orders, 1);
  assert.equal(calls.stockUpdates, 1);
});

test("failed conditional product stock decrement aborts checkout before committing idempotency result", async () => {
  const { service, calls } = buildCheckoutService({ stockResult: null, idempotencyEnabled: true });
  await assert.rejects(
    service.checkout(9, checkoutPayload, idempotencyKey),
    { code: "CART_STOCK_EXCEEDED", statusCode: 409 }
  );
  assert.equal(calls.stockUpdates, 1);
  assert.equal(calls.idempotencyCompleted, 0);
});

test("checkout keeps working without the idempotency migration while the feature is disabled", async () => {
  const { service, calls } = buildCheckoutService({ idempotencyEnabled: false });
  const result = await service.checkout(9, checkoutPayload);

  assert.equal(result.order.id, 501);
  assert.equal(result.idempotentReplay, false);
  assert.equal("cart" in result, false, "checkout should not wait for a post-commit cart reload");
  assert.equal(calls.orders, 1);
  assert.equal(calls.idempotencyClaims, 0);
  assert.equal(calls.idempotencyCompleted, 0);
  assert.equal(calls.cartReads, 0);
});

test("checkout-attempt order codes are deterministic and scoped to a customer", () => {
  const first = createCheckoutAttemptOrderCode("customer:9", idempotencyKey);
  assert.equal(first, createCheckoutAttemptOrderCode("customer:9", idempotencyKey));
  assert.notEqual(first, createCheckoutAttemptOrderCode("customer:10", idempotencyKey));
  assert.match(first, /^ORD-[A-F0-9]{24}$/);
});

test("with the feature flag off, duplicate POSTs using one attempt key replay the saved order without repeating writes", async () => {
  const { service, calls } = buildCheckoutService({ idempotencyEnabled: false });
  const first = await service.checkout(9, checkoutPayload, idempotencyKey);
  const replay = await service.checkout(9, checkoutPayload, idempotencyKey);

  assert.equal(first.idempotentReplay, false);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.order.id, first.order.id);
  assert.equal(replay.order.orderCode, first.order.orderCode);
  assert.equal(calls.orderAttempts, 2, "the retry is rejected at the existing unique order_code constraint");
  assert.equal(calls.orders, 1);
  assert.equal(calls.paymentTransactions, 1);
  assert.equal(calls.stockUpdates, 1);
  assert.equal(calls.notifications, 3);
  assert.equal(calls.idempotencyClaims, 0);
  assert.equal(calls.idempotencyCompleted, 0);
});

test("a checkout attempt key cannot recover or replay an order with a different payload", async () => {
  const { service, calls } = buildCheckoutService({ idempotencyEnabled: false });
  await service.checkout(9, checkoutPayload, idempotencyKey);

  await assert.rejects(
    service.checkout(9, { ...checkoutPayload, customerPhone: "0911111111" }, idempotencyKey),
    { code: "CHECKOUT_ATTEMPT_REUSED", statusCode: 409 }
  );
  assert.equal(calls.orders, 1);
  assert.equal(calls.paymentTransactions, 1);
  assert.equal(calls.stockUpdates, 1);
});

test("checkout recovery returns only the exact customer attempt and preserves its unpaid QR guide", async () => {
  const order = new Order({
    id: 501,
    order_code: createCheckoutAttemptOrderCode("customer:9", idempotencyKey),
    customer_id: 9,
    payment_method: "bank_transfer",
    payment_status: "unpaid",
    status: "pending",
    grand_total: 130000
  });
  const guide = { provider: "BANK_PERSONAL_QR", status: "PENDING", orderId: 501, orderCode: order.orderCode, qrCodeUrl: "assets/images/payments/bank-personal-qr.png", rawAccountNumber: "hidden" };
  const transaction = new PaymentTransaction({
    id: 601,
    order_id: 501,
    method: "bank_transfer",
    status: "pending",
    currency: "VND",
    metadata: { checkoutAttemptId: idempotencyKey, checkoutAttemptHash: "request-hash", paymentGuide: guide }
  });
  const lookups = [];
  const service = new CartService({
    async findCheckoutAttempt(customerId, orderCode) {
      lookups.push({ customerId, orderCode });
      return customerId === 9 && orderCode === order.orderCode ? { order, paymentTransaction: transaction } : null;
    }
  }, {}, {}, {}, {}, async (callback) => callback({}), false);

  const found = await service.getCheckoutAttempt(9, idempotencyKey, { expectedHash: "request-hash" });
  const otherCustomer = await service.getCheckoutAttempt(10, idempotencyKey);
  assert.equal(found.status, "confirmed");
  assert.equal(found.order.id, 501);
  assert.equal(found.payment.status, "pending");
  assert.equal(found.paymentGuide.qrCodeUrl, guide.qrCodeUrl);
  assert.equal("rawAccountNumber" in found.paymentGuide, false);
  assert.deepEqual(otherCustomer, { status: "not_found" });
  assert.deepEqual(lookups.map(({ customerId }) => customerId), [9, 10]);
});

test("checkout recovery rejects a mismatched payload hash and never returns a different order", async () => {
  const order = new Order({
    id: 501,
    orderCode: createCheckoutAttemptOrderCode("customer:9", idempotencyKey),
    customerId: 9
  });
  const transaction = new PaymentTransaction({
    id: 601,
    orderId: 501,
    metadata: { checkoutAttemptId: idempotencyKey, checkoutAttemptHash: "original-hash" }
  });
  const service = new CartService({
    async findCheckoutAttempt() { return { order, paymentTransaction: transaction }; }
  }, {}, {}, {}, {}, async (callback) => callback({}), false);

  await assert.rejects(
    service.getCheckoutAttempt(9, idempotencyKey, { expectedHash: "different-hash" }),
    { code: "CHECKOUT_ATTEMPT_REUSED", statusCode: 409 }
  );
});

test("legacy checkout recovery finds its order by the durable idempotency key", async () => {
  const order = new Order({ id: 509, order_code: "ORD-LEGACY-RANDOM", customer_id: 9, payment_method: "cod" });
  const storedResult = { payment: { id: 611, method: "cod", status: "pending" }, paymentGuide: null, payment_guide: null };
  const service = new CartService({
    async findCheckoutAttempt() { return null; },
    async findOrderById(orderId) { return Number(orderId) === order.id ? order : null; }
  }, {}, {}, {}, {
    async find(actorScope, key) {
      return actorScope === "customer:9" && key === idempotencyKey
        ? { order_id: order.id, response_json: storedResult }
        : null;
    }
  }, async (callback) => callback({}), true);

  const found = await service.getCheckoutAttempt(9, idempotencyKey, { recoveryVersion: 1 });
  assert.equal(found.status, "confirmed");
  assert.equal(found.order.orderCode, "ORD-LEGACY-RANDOM");
  assert.equal(found.payment.id, 611);
});

test("legacy checkout recovery only unlocks when the backend can safely reuse the exact key", async () => {
  const serviceWithIdempotency = new CartService({
    async findCheckoutAttempt() { return null; }
  }, {}, {}, {}, { async find() { return null; } }, async (callback) => callback({}), true);
  const serviceWithoutIdempotency = new CartService({
    async findCheckoutAttempt() { return null; }
  }, {}, {}, {}, {}, async (callback) => callback({}), false);

  assert.deepEqual(
    await serviceWithIdempotency.getCheckoutAttempt(9, idempotencyKey, { recoveryVersion: 1 }),
    { status: "retryable" }
  );
  assert.deepEqual(
    await serviceWithoutIdempotency.getCheckoutAttempt(9, idempotencyKey, { recoveryVersion: 1 }),
    { status: "not_found" }
  );
  assert.deepEqual(
    await serviceWithoutIdempotency.getCheckoutAttempt(9, idempotencyKey, { recoveryVersion: 2 }),
    { status: "retryable" }
  );
});

test("legacy recovery can use an existing idempotency record while the optional feature is currently disabled", async () => {
  const order = new Order({ id: 510, order_code: "ORD-LEGACY-RANDOM-2", customer_id: 9, payment_method: "cod" });
  const service = new CartService({
    async findCheckoutAttempt() { return null; },
    async findOrderById() { return order; }
  }, {}, {}, {}, {
    async find() { return { order_id: order.id, response_json: { payment: { id: 612 } } }; }
  }, async (callback) => callback({}), false);

  const found = await service.getCheckoutAttempt(9, idempotencyKey, { recoveryVersion: 1 });
  assert.equal(found.status, "confirmed");
  assert.equal(found.order.orderCode, "ORD-LEGACY-RANDOM-2");
});

test("direct order creation does not require the optional idempotency table while disabled", async () => {
  const calls = { create: 0, claim: 0, complete: 0 };
  const order = { toJSON: () => ({ id: 601, orderCode: "ORD-LEGACY-601" }) };
  const repository = {
    async create() { calls.create += 1; return 601; },
    async createDetails() {},
    async addHistory() {},
    async findById() { return order; }
  };
  const idempotencyRepository = {
    async claim() { calls.claim += 1; },
    async complete() { calls.complete += 1; }
  };
  const service = new OrderService(repository, async (callback) => callback({}), idempotencyRepository, false);
  const result = await service.createOrder({
    customerName: "Legacy customer",
    customerEmail: "legacy@example.invalid",
    customerPhone: "0900000000",
    shippingAddress: { detail_address: "Legacy address" },
    items: [{ productName: "Item", productSku: "SKU-1", quantity: 1, unitPrice: 1000 }]
  }, 4);

  assert.deepEqual(result, { order: order.toJSON(), idempotentReplay: false });
  assert.equal(calls.create, 1);
  assert.equal(calls.claim, 0);
  assert.equal(calls.complete, 0);
});
