import assert from "node:assert/strict";
import test from "node:test";
import { OrderController } from "../controllers/order.controller.js";
import { CartController } from "../controllers/cart.controller.js";

test("legacy customer order creation delegates to validated cart checkout", async () => {
  const calls = [];
  const controller = new OrderController({
    async createOrder() { throw new Error("untrusted direct order creation must not be used"); }
  }, {
    async checkout(userId, payload, idempotencyKey) {
      calls.push({ userId, payload, idempotencyKey });
      return { order: { id: 101 }, payment: { status: "pending" } };
    }
  }, true);
  const request = { user: { id: 9 }, body: { checkoutMode: "buy_now", items: [{ product_id: 2, quantity: 1 }] }, headers: { "idempotency-key": "12345678-1234-4234-8234-123456789012" } };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  controller.storeMyOrder(request, response, assert.fail);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, [{ userId: 9, payload: request.body, idempotencyKey: "12345678-1234-4234-8234-123456789012" }]);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.order.id, 101);
});

test("admin order creation passes its actor-scoped key and uses 200 for a replay", async () => {
  const calls = [];
  const controller = new OrderController({
    async createOrder(payload, userId, options) {
      calls.push({ payload, userId, options });
      return { order: { id: 202 }, idempotentReplay: true };
    }
  }, {}, true);
  const request = {
    user: { id: 4, role: "admin" },
    body: { customerId: 9, items: [{ productId: 2, quantity: 1 }] },
    headers: { "idempotency-key": "12345678-1234-4234-8234-123456789012" }
  };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  await controller.store(request, response, assert.fail);
  assert.equal(calls[0].options.idempotencyKey, request.headers["idempotency-key"]);
  assert.equal(calls[0].options.actorScope, "admin:admin:4");
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.order.id, 202);
});

test("checkout controllers accept legacy requests while idempotency is disabled", async () => {
  const calls = [];
  const controller = new OrderController({
    async createOrder() { throw new Error("customer order creation must use cart checkout"); }
  }, {
    async checkout(userId, payload, idempotencyKey) {
      calls.push({ userId, payload, idempotencyKey });
      return { order: { id: 303 }, payment: { status: "pending" }, idempotentReplay: false };
    }
  }, false);
  const request = {
    user: { id: 9 },
    body: { checkoutMode: "buy_now", items: [{ product_id: 2, quantity: 1 }] },
    headers: {}
  };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  controller.storeMyOrder(request, response, assert.fail);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, [{ userId: 9, payload: request.body, idempotencyKey: null }]);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.order.id, 303);
});

test("checkout correlation key is forwarded while the optional idempotency table is disabled", async () => {
  const key = "12345678-1234-4234-8234-123456789012";
  const calls = [];
  const controller = new CartController({
    async checkout(userId, payload, attemptId) {
      calls.push({ userId, payload, attemptId });
      return { order: { id: 404 }, idempotentReplay: false };
    }
  }, false);
  const request = { user: { id: 9 }, body: { checkoutMode: "buy_now" }, headers: { "idempotency-key": key } };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  await controller.checkout(request, response, assert.fail);
  assert.deepEqual(calls, [{ userId: 9, payload: request.body, attemptId: key }]);
  assert.equal(response.statusCode, 201);
});

test("checkout recovery controller scopes the lookup to the authenticated customer", async () => {
  const calls = [];
  const result = { status: "confirmed", order: { id: 505, orderCode: "ORD-505" } };
  const controller = new OrderController({}, {
    async getCheckoutAttempt(customerId, attemptId, options) {
      calls.push({ customerId, attemptId, options });
      return result;
    }
  }, false);
  const request = {
    user: { id: 9 },
    params: { attemptId: "12345678-1234-4234-8234-123456789012" },
    query: { recoveryVersion: "1" }
  };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  await controller.checkoutAttempt(request, response, assert.fail);
  assert.deepEqual(calls, [{ customerId: 9, attemptId: request.params.attemptId, options: { recoveryVersion: 1 } }]);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.data, result);
});
