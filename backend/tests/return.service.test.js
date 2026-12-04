import assert from "node:assert/strict";
import test from "node:test";
import { ReturnService } from "../services/return.service.js";

function createExchangeHarness({ stock = 5, failAfterMovement = false, requestStatus = "inspected" } = {}) {
  let currentStock = stock;
  const movements = [];
  const request = { id: 4, order_id: 31, request_type: "exchange", status: requestStatus, request_code: "RT-31" };
  const task = { id: 12, task_type: "exchange_delivery", status: "failed", shipper_id: 8, inventory_issued_at: null, attempt_count: 1 };
  const calls = [];
  const connection = { async execute() { return [[], []]; } };
  const repository = {
    async lockRequest() { return request; },
    async getActiveShipper(id) { return id === 8 ? { id, full_name: "Shipper" } : null; },
    async getRequestItemsForUpdate() { return [{ id: 10, order_detail_id: 7, order_id: 31, product_id: 1, replacement_product_id: 2, replacement_variant_id: 9, quantity_received: 2, replacement_name_snapshot: "Áo mới", replacement_sku_snapshot: "NEW-09", replacement_size_snapshot: "M", replacement_color_snapshot: "Navy" }]; },
    async createOrReassignTask() { task.status = "assigned"; task.attempt_count += 1; calls.push("assigned"); return task.id; },
    async lockTask() { return task; },
    async markInventoryIssued() { if (failAfterMovement) throw new Error("ledger transaction failed"); task.inventory_issued_at = new Date(); calls.push("issued"); },
    async updateRequestStatus(_id, _from, to) { request.status = to; calls.push(`request:${to}`); },
    async recordTaskAssignment() { calls.push("assignment-event"); },
    async getRequest() { return { ...request, customer_id: 17, order_code: "NL-31" }; },
    async listRequestItems() { return []; }, async listMedia() { return []; }, async listEvents() { return []; },
    async listTasks() { return []; }, async listRefunds() { return []; }
  };
  const inventory = {
    async lockProduct() { return { id: 2, name: "Áo mới", sku: "NEW", stock: currentStock, variant_count: 1 }; },
    async lockVariant() { return { id: 9, product_id: 2, sku: "NEW-09", size: "M", color: "Navy", stock: currentStock }; },
    async updateStock({ stock: next }) { currentStock = next; return true; },
    async insertMovement(movement) { movements.push(movement); return movements.length; }
  };
  const transactionRunner = async (callback) => {
    const snapshot = { stock: currentStock, movements: structuredClone(movements), request: structuredClone(request), task: structuredClone(task) };
    try { return await callback(connection); }
    catch (error) {
      currentStock = snapshot.stock;
      movements.splice(0, movements.length, ...snapshot.movements);
      Object.assign(request, snapshot.request);
      Object.assign(task, snapshot.task);
      throw error;
    }
  };
  return { service: new ReturnService(repository, inventory, {}, transactionRunner), getStock: () => currentStock, movements, request, task, calls };
}

test("exchange shipment decrements the shared SKU stock and writes an idempotent movement", async () => {
  const harness = createExchangeHarness({ stock: 5 });
  const result = await harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" });

  assert.equal(harness.getStock(), 3);
  assert.equal(harness.movements.length, 1);
  assert.equal(harness.movements[0].type, "exchange");
  assert.equal(harness.movements[0].delta, -2);
  assert.equal(harness.movements[0].stockBefore, 5);
  assert.equal(harness.movements[0].stockAfter, 3);
  assert.match(harness.movements[0].referenceKey, /attempt:2:exchange-issue$/);
  assert.equal(result.request.status, "exchange_delivery_assigned");
});

test("exchange retry is available after a failed attempt restored stock", async () => {
  const harness = createExchangeHarness({ stock: 5, requestStatus: "exchange_delivery_failed" });
  const result = await harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" });

  assert.equal(harness.getStock(), 3);
  assert.equal(harness.task.attempt_count, 2);
  assert.equal(result.request.status, "exchange_delivery_assigned");
});

test("exchange shipment rejects insufficient SKU stock without changing inventory", async () => {
  const harness = createExchangeHarness({ stock: 1 });

  await assert.rejects(
    harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" }),
    (error) => error.code === "RETURN_EXCHANGE_STOCK_INSUFFICIENT"
  );
  assert.equal(harness.getStock(), 1);
  assert.equal(harness.movements.length, 0);
  assert.equal(harness.request.status, "inspected");
});

test("a stock ledger failure rolls back the replacement balance and request state", async () => {
  const harness = createExchangeHarness({ stock: 5, failAfterMovement: true });

  await assert.rejects(
    harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" }),
    /ledger transaction failed/
  );
  assert.equal(harness.getStock(), 5);
  assert.equal(harness.movements.length, 0);
  assert.equal(harness.request.status, "inspected");
  assert.equal(harness.task.inventory_issued_at, null);
});

test("a shipper cannot update a return task assigned to another account", async () => {
  const connection = { async execute() { return [[{ request_id: 4 }], []]; } };
  let changed = false;
  const repository = {
    async lockRequest() { return { id: 4, order_id: 31, request_type: "refund", status: "pickup_assigned" }; },
    async lockTask() { return { id: 12, request_id: 4, shipper_id: 8, task_type: "pickup", status: "assigned" }; },
    async updateTask() { changed = true; }
  };
  const service = new ReturnService(repository, {}, {}, async (callback) => callback(connection));

  await assert.rejects(service.updateShipperTask(12, { status: "accepted" }, { id: 9 }), (error) => error.statusCode === 404);
  assert.equal(changed, false);
});
