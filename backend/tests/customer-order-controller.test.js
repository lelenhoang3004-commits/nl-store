import assert from "node:assert/strict";
import test from "node:test";
import { OrderController } from "../controllers/order.controller.js";

test("legacy customer order creation delegates to validated cart checkout", async () => {
  const calls = [];
  const controller = new OrderController({
    async createOrder() { throw new Error("untrusted direct order creation must not be used"); }
  }, {
    async checkout(userId, payload) {
      calls.push({ userId, payload });
      return { order: { id: 101 }, payment: { status: "pending" } };
    }
  });
  const request = { user: { id: 9 }, body: { checkoutMode: "buy_now", items: [{ product_id: 2, quantity: 1 }] } };
  const response = {
    statusCode: 0,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  controller.storeMyOrder(request, response, assert.fail);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, [{ userId: 9, payload: request.body }]);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.order.id, 101);
});
