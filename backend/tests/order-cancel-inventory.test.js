import assert from "node:assert/strict";
import test from "node:test";
import { OrderService } from "../services/order.service.js";
import { OrderRepository } from "../repositories/order.repository.js";
import { AdminOrderRepository } from "../repositories/admin-order.repository.js";

function makeOrderRepository(overrides = {}) {
  const order = { id: 8, customerId: 12, status: "pending", paymentStatus: "unpaid", toJSON() { return { ...this }; } };
  const calls = [];
  const repository = {
    async findByIdForUpdate() { return order; },
    async findById() { return order; },
    async findTransactionsByOrderId() { return []; },
    async findDetailsByOrderId() { calls.push("details"); return [{ id: 3, productId: 5, variantId: 6, quantity: 2 }]; },
    async restoreInventory() { calls.push("restore"); },
    async cancelOrder() { calls.push("cancel"); return true; },
    async cancelOpenPaymentTransactions() { calls.push("cancelPayments"); },
    async addHistory() { calls.push("history"); },
    calls,
    ...overrides
  };
  return repository;
}

test("customer cancellation stops and rolls back when inventory restoration fails", async () => {
  const repository = makeOrderRepository({ async restoreInventory() { throw new Error("database unavailable"); } });
  let committed = false;
  const service = new OrderService(repository, async (callback) => {
    try { const result = await callback({}); committed = true; return result; }
    catch (error) { throw error; }
  });

  await assert.rejects(service.cancelCustomerOrder(8, 12), /database unavailable/);
  assert.equal(committed, false);
  assert.equal(repository.calls.includes("cancel"), false);
});

test("customer cancellation does not proceed when order details cannot be loaded", async () => {
  const repository = makeOrderRepository({ async findDetailsByOrderId() { throw new Error("details unavailable"); } });
  const service = new OrderService(repository, async (callback) => callback({}));

  await assert.rejects(service.cancelCustomerOrder(8, 12), /details unavailable/);
  assert.equal(repository.calls.includes("restore"), false);
  assert.equal(repository.calls.includes("cancel"), false);
});

test("customer cancellation before pickup stops the shipment and safely restores reserved stock", async () => {
  const repository = makeOrderRepository();
  const shipment = { id: 55, order_id: 8, status: "assigned" };
  const shippingCalls = [];
  const shippingRepository = {
    async findShipmentByOrderForUpdate() { return shipment; },
    async cancelShipmentForCustomer(_shipment, status) { shipment.status = status; shippingCalls.push(`status:${status}`); },
    async recordEvent(event) { shippingCalls.push(`event:${event.type}`); },
    async voidPendingCod() { shippingCalls.push("void-cod"); }
  };
  const service = new OrderService(repository, async (callback) => callback({}), {}, false, {}, shippingRepository);

  await service.cancelCustomerOrder(8, 12, { reason: "Khách đổi ý" });

  assert.equal(shipment.status, "failed");
  assert.ok(repository.calls.includes("restore"));
  assert.ok(repository.calls.includes("cancel"));
  assert.deepEqual(shippingCalls, ["status:failed", "event:customer_cancelled", "void-cod"]);
});

test("Customer cancellation reconciles Rewards from the persisted order within the same transaction", async () => {
  const repository = makeOrderRepository();
  const connection = { transaction: "qa" };
  const rewardsCalls = [];
  const rewardsService = {
    async syncOrderSettlement(orderId, tx, actorId) { rewardsCalls.push({ orderId, tx, actorId }); },
    async cancelOrderRewards() { assert.fail("Customer cancellation must reload the persisted order through settlement sync"); }
  };
  const service = new OrderService(
    repository,
    async (callback) => callback(connection),
    {}, false, {}, null, null, rewardsService
  );

  await service.cancelCustomerOrder(8, 12, { reason: "QA cancellation" });

  assert.deepEqual(rewardsCalls, [{ orderId: 8, tx: connection, actorId: 12 }]);
  assert.ok(repository.calls.includes("cancel"));
});

test("customer cancellation after pickup starts a return and defers stock restoration until receipt", async () => {
  const repository = makeOrderRepository({
    async findByIdForUpdate() { return { id: 8, customerId: 12, status: "shipping", paymentStatus: "unpaid" }; }
  });
  const shipment = { id: 56, order_id: 8, status: "in_transit" };
  const shippingCalls = [];
  const shippingRepository = {
    async findShipmentByOrderForUpdate() { return shipment; },
    async cancelShipmentForCustomer(_shipment, status) { shipment.status = status; shippingCalls.push(`status:${status}`); },
    async recordEvent(event) { shippingCalls.push(`event:${event.type}`); },
    async voidPendingCod() { shippingCalls.push("void-cod"); }
  };
  const service = new OrderService(repository, async (callback) => callback({}), {}, false, {}, shippingRepository);

  await service.cancelCustomerOrder(8, 12, { reason: "Khách yêu cầu hủy" });

  assert.equal(shipment.status, "returning");
  assert.equal(repository.calls.includes("details"), false);
  assert.equal(repository.calls.includes("restore"), false);
  assert.ok(repository.calls.includes("cancel"));
  assert.deepEqual(shippingCalls, ["status:returning", "event:return_started", "void-cod"]);
});

test("customer receipt confirmation completes both order and shipment without settling COD", async () => {
  const order = { id: 8, customerId: 12, status: "shipping", paymentStatus: "unpaid", toJSON() { return { ...this }; } };
  const calls = [];
  const repository = makeOrderRepository({
    async findByIdForUpdate() { return order; },
    async findById() { return order; },
    async updateStatus(_id, payload) { order.status = payload.status; calls.push(`order:${payload.status}`); },
    async addHistory(_id, payload) { calls.push(`history:${payload.status}`); }
  });
  const shipment = { id: 56, order_id: 8, status: "in_transit" };
  const shippingRepository = {
    async findShipmentByOrderForUpdate() { return shipment; },
    async updateShipmentStatus(_shipment, status) { shipment.status = status; calls.push(`shipment:${status}`); },
    async recordEvent(event) { calls.push(`event:${event.type}:${event.actorRole}`); },
    async getCustomerTracking() { return { status: shipment.status }; },
    async confirmCodPayment() { calls.push("cod-paid"); }
  };
  const service = new OrderService(repository, async (callback) => callback({}), {}, false, {}, shippingRepository);

  const result = await service.confirmCustomerOrderReceived(8, 12);

  assert.equal(result.status, "completed");
  assert.equal(shipment.status, "delivered");
  assert.deepEqual(calls, ["shipment:delivered", "event:delivered:CUSTOMER", "order:completed", "history:completed"]);
});

test("order repository propagates a product inventory restore error", async () => {
  const repository = new OrderRepository();
  let calls = 0;
  repository.execute = async () => {
    calls += 1;
    if (calls === 2) throw new Error("product inventory update failed");
    return [{ affectedRows: 1 }];
  };

  await assert.rejects(repository.restoreInventory([{ productId: 5, variantId: 6, quantity: 2 }], {}), /product inventory update failed/);
  assert.equal(calls, 2);
});

test("order repository propagates a variant inventory restore error", async () => {
  const repository = new OrderRepository();
  repository.execute = async () => { throw new Error("variant inventory update failed"); };

  await assert.rejects(repository.restoreInventory([{ productId: 5, variantId: 6, quantity: 2 }], {}), /variant inventory update failed/);
});

test("admin order repository restores both variant and product stock", async () => {
  const repository = new AdminOrderRepository();
  const statements = [];
  const connection = { async execute(sql) { statements.push(sql); return [{ affectedRows: 1 }]; } };

  await repository.restoreInventory([{ productId: 5, variantId: 6, quantity: 2 }], connection);
  assert.match(statements[0], /SELECT id FROM products .*FOR UPDATE/);
  assert.match(statements[1], /SELECT id FROM product_variants .*FOR UPDATE/);
  const updates = statements.filter((sql) => /^\s*UPDATE\b/i.test(sql));
  assert.equal(updates.length, 2);
  assert.match(updates[0], /UPDATE product_variants/);
  assert.match(updates[1], /UPDATE products/);
});

test("admin order repository stops if variant stock was not restored", async () => {
  const repository = new AdminOrderRepository();
  const statements = [];
  const connection = { async execute(sql) { statements.push(sql); return [{ affectedRows: 0 }]; } };

  await assert.rejects(repository.restoreInventory([{ productId: 5, variantId: 6, quantity: 2 }], connection), (error) => error.code === "ORDER_VARIANT_NOT_FOUND");
  assert.equal(statements.filter((sql) => /^\s*UPDATE\b/i.test(sql)).length, 1);
  assert.equal(statements.some((sql) => /UPDATE products/i.test(sql)), false);
});
