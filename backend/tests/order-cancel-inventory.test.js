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

test("customer cancellation does not restore stock for an order already assigned to a shipper", async () => {
  const repository = makeOrderRepository();
  const shippingRepository = { async findShipmentByOrderForUpdate() { return { id: 55, status: "assigned" }; } };
  const service = new OrderService(repository, async (callback) => callback({}), {}, false, {}, shippingRepository);

  await assert.rejects(service.cancelCustomerOrder(8, 12), (error) => error.code === "ORDER_SHIPMENT_ALREADY_ASSIGNED");
  assert.equal(repository.calls.includes("restore"), false);
  assert.equal(repository.calls.includes("cancel"), false);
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
