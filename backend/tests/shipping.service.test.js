import assert from "node:assert/strict";
import test from "node:test";
import { ShippingService } from "../services/shipping.service.js";
import { authorizeRoles } from "../middleware/role.middleware.js";

function transactionRunner(callback) { return callback({ async execute() { return [{ affectedRows: 1 }]; } }); }

test("assignment locks the order first and creates its shipment and COD ledger", async () => {
  const calls = [];
  let assignedShipmentId = null;
  const repository = {
    async findOrderForUpdate() { calls.push("order"); return { id: 31, order_code: "NL-31", status: "confirmed", payment_method: "cod", payment_status: "unpaid", grand_total: 125000 }; },
    async findShipperById() { calls.push("shipper"); return { id: 8, fullName: "Linh", status: "active", isAvailable: true }; },
    async findShipmentByOrderForUpdate() { calls.push("shipment"); return null; },
    async createShipment(orderId, shipperId, estimate) { assignedShipmentId = 61; calls.push("create"); assert.equal(orderId, 31); assert.equal(shipperId, 8); assert.ok(estimate.days >= 2 && estimate.days <= 4); assert.match(estimate.date, /^\d{4}-\d{2}-\d{2}$/); return assignedShipmentId; },
    async createPendingCod(shipmentId, orderId, amount) { calls.push("cod"); assert.deepEqual([shipmentId, orderId, amount], [61, 31, 125000]); },
    async recordEvent(event) { calls.push("event"); assert.equal(event.type, "assigned"); }
  };
  const service = new ShippingService(repository, {}, {}, {}, transactionRunner, {});
  const result = await service.assign(31, 8, { id: 2, role: "ADMIN" });
  assert.deepEqual(calls.slice(0, 3), ["order", "shipper", "shipment"]);
  assert.equal(result.shipmentId, assignedShipmentId);
  assert.equal(result.shipperId, 8);
  assert.equal(result.status, "assigned");
  assert.ok(result.estimatedDeliveryDays >= 2 && result.estimatedDeliveryDays <= 4);
  assert.match(result.estimatedDeliveryDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(calls.includes("cod"));
  assert.ok(calls.includes("event"));
});

test("admin can reassign a failed shipment to an available shipper for another delivery attempt", async () => {
  const calls = [];
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "failed", estimated_delivery_days: 3, estimated_delivery_date: "2026-12-09" };
  const repository = {
    async findOrderForUpdate() { return { id: 31, status: "shipping", payment_method: "cod", payment_status: "unpaid", grand_total: 125000 }; },
    async findShipperById(id) { return { id, fullName: "Mai", status: "active", isAvailable: true }; },
    async findShipmentByOrderForUpdate() { return shipment; },
    async reassignShipment(id, shipperId) { calls.push(["reassign", id, shipperId]); },
    async createPendingCod() { calls.push(["cod"]); },
    async recordEvent(event) { calls.push([event.type, event.from, event.to]); }
  };
  const service = new ShippingService(repository, {}, {}, {}, transactionRunner, {});

  await service.assign(31, 12, { id: 2, role: "ADMIN" }, "Giao lại sau lần thất bại");
  assert.deepEqual(calls, [["reassign", 61, 12], ["cod"], ["reassigned", "failed", "assigned"]]);
});

test("shipper can accept and deliver only assigned shipments, without auto-paying COD", async () => {
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "assigned", order_status: "confirmed", customer_id: 17, order_code: "NL-31", payment_method: "cod" };
  const order = { id: 31, status: "confirmed" };
  const calls = [];
  const repository = {
    async getShipperShipment(id, shipperId) { return id === 61 && shipperId === 8 ? { id, orderId: 31 } : null; },
    async findOrderForUpdate(id) { calls.push("lock-order"); return id === 31 ? order : null; },
    async findShipmentForUpdate(id) { calls.push("lock-shipment"); return id === 61 ? shipment : null; },
    async updateShipmentStatus(current, status) { current.status = status; calls.push(`status:${status}`); },
    async updateOrderStatus(orderId, status) { order.status = status; shipment.order_status = status; calls.push(`order:${status}`); },
    async recordEvent(event) { calls.push(`event:${event.type}`); },
    async confirmCodPayment() { calls.push("auto-paid"); }
  };
  const notifications = { async notifyCustomer(_id, message) { calls.push(`notification:${message.type}`); } };
  const service = new ShippingService(repository, {}, {}, notifications, transactionRunner, {});
  for (const status of ["accepted", "picked_up", "in_transit", "delivered"]) {
    await service.updateMyShipment(61, { status }, { id: 8 });
  }
  assert.equal(shipment.status, "delivered");
  assert.equal(order.status, "completed");
  assert.ok(calls.includes("notification:ORDER_SHIPPING"));
  assert.ok(calls.includes("notification:ORDER_DELIVERED"));
  assert.equal(calls.includes("auto-paid"), false);
  assert.ok(calls.indexOf("lock-order") < calls.indexOf("lock-shipment"));
});

test("failed delivery requires a reason and remains a shipment event", async () => {
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "in_transit", order_status: "shipping" };
  const events = [];
  const repository = {
    async getShipperShipment() { return { id: 61, orderId: 31 }; },
    async findOrderForUpdate() { return { id: 31 }; },
    async findShipmentForUpdate() { return shipment; },
    async updateShipmentStatus(current, status, values) { current.status = status; current.failure_reason = values.reason; },
    async recordEvent(event) { events.push(event); },
    async countShipmentFailures() { return 1; }
  };
  const service = new ShippingService(repository, {}, {}, {}, transactionRunner, {});
  await assert.rejects(service.updateMyShipment(61, { status: "failed", reason: "No" }, { id: 8 }), (error) => error.code === "SHIPMENT_FAILURE_REASON_REQUIRED");
  await service.updateMyShipment(61, { status: "failed", reason: "Khách hẹn giao lại ngày mai" }, { id: 8 });
  assert.equal(shipment.status, "failed");
  assert.equal(events[0].type, "failed");
});

test("third failed delivery attempt starts return and notifies the customer in the same transaction", async () => {
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "in_transit", order_status: "shipping", customer_id: 17, order_code: "NL-31" };
  const calls = [];
  const repository = {
    async getShipperShipment() { return { id: 61, orderId: 31 }; },
    async findOrderForUpdate() { return { id: 31 }; },
    async findShipmentForUpdate() { return shipment; },
    async updateShipmentStatus(current, status) { current.status = status; calls.push(`status:${status}`); },
    async recordEvent(event) { calls.push(`event:${event.type}`); },
    async countShipmentFailures() { return 3; },
    async markShipmentReturning(current) { current.status = "returning"; calls.push("status:returning"); }
  };
  const notifications = { async notifyCustomer(_id, message) { calls.push(`notification:${message.type}`); } };
  const service = new ShippingService(repository, {}, {}, notifications, transactionRunner, {});

  const result = await service.updateMyShipment(61, { status: "failed", reason: "Khách không nghe điện thoại" }, { id: 8 });
  assert.deepEqual(result, { shipmentId: 61, status: "returning", failedAttempts: 3, replayed: false });
  assert.deepEqual(calls, ["status:failed", "event:failed", "status:returning", "event:return_started", "notification:ORDER_RETURNING"]);
});

test("a three-attempt return is closed only after its delivery estimate expires", async () => {
  const shipment = { id: 61, order_id: 31, status: "returning", order_status: "shipping", customer_id: 17, order_code: "NL-31", payment_status: "unpaid", estimated_delivery_date: "2026-12-10" };
  const calls = [];
  let expired = false;
  const repository = {
    async listExpiredReturningShipmentIds() { return [61]; },
    async findShipmentOrderId() { return 31; },
    async findOrderForUpdate() { calls.push("lock-order"); return { id: 31 }; },
    async findShipmentForUpdate() { calls.push("lock-shipment"); return shipment; },
    async countShipmentFailures() { return 3; },
    async isShipmentEstimateExpired() { return expired; },
    async updateOrderStatus(_id, status) { shipment.order_status = status; calls.push(`order:${status}`); },
    async voidPendingCod() { calls.push("void-cod"); },
    async recordEvent(event) { calls.push(`event:${event.type}`); }
  };
  const notifications = { async notifyCustomer(_id, message) { calls.push(`customer:${message.type}`); }, async notifyAdmin(_message) { calls.push("admin"); } };
  const service = new ShippingService(repository, {}, {}, notifications, transactionRunner, {});

  assert.deepEqual(await service.processExpiredFailedDeliveries(), { processed: 0 });
  assert.equal(shipment.order_status, "shipping");
  expired = true;
  assert.deepEqual(await service.processExpiredFailedDeliveries(), { processed: 1 });
  assert.equal(shipment.order_status, "cancelled");
  assert.deepEqual(calls.slice(-4), ["order:cancelled", "void-cod", "event:delivery_failed", "customer:ORDER_DELIVERY_FAILED"]);
});

test("COD is separate from delivery and is recorded only after the exact amount is confirmed", async () => {
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "in_transit", order_status: "shipping", payment_method: "cod", customer_id: 17, order_code: "NL-31" };
  const cod = { id: 9, status: "pending", expected_amount: 125000, collected_amount: 0 };
  const calls = [];
  const repository = {
    async getShipperShipment() { return { id: 61, orderId: 31 }; },
    async findOrderForUpdate() { return { id: 31 }; },
    async findShipmentForUpdate() { return shipment; },
    async findCodForUpdate() { return cod; },
    async markCodCollected(_cod, payload) { cod.status = "collected"; cod.collected_amount = payload.amount; calls.push("collected"); },
    async recordEvent(event) { calls.push(event.type); }
  };
  const notifications = { async notifyCustomer(_id, message) { calls.push(message.type); } };
  const service = new ShippingService(repository, {}, {}, notifications, transactionRunner, {});
  await assert.rejects(service.confirmCodCollection(61, { amount: 125000 }, { id: 8 }), (error) => error.code === "COD_REQUIRES_DELIVERY");

  shipment.status = "delivered";
  const result = await service.confirmCodCollection(61, { amount: 125000 }, { id: 8 });
  assert.deepEqual(result, { status: "collected", amount: 125000, replayed: false });
  assert.deepEqual(calls, ["collected", "COD_COLLECTED", "cod_collected"]);
  assert.equal(cod.status, "collected");

  const replay = await service.confirmCodCollection(61, { amount: 125000 }, { id: 8 });
  assert.deepEqual(replay, { status: "collected", amount: 125000, replayed: true });
  assert.deepEqual(calls, ["collected", "COD_COLLECTED", "cod_collected"]);
});

test("store reconciliation settles COD payment and rewards in the same transaction", async () => {
  const shipment = { id: 61, order_id: 31, status: "delivered", customer_id: 17, order_code: "NL-31" };
  const cod = { id: 9, status: "collected", expected_amount: 125000, collected_amount: 125000 };
  const calls = [];
  const repository = {
    async findShipmentOrderId(id) { assert.equal(id, 61); return 31; },
    async findOrderForUpdate(id) { assert.equal(id, 31); return { id, status: "completed" }; },
    async findShipmentForUpdate(id) { assert.equal(id, 61); return shipment; },
    async findCodForUpdate(id) { assert.equal(id, 61); return cod; },
    async markCodReconciled(id, actorId) { calls.push(["reconciled", id, actorId]); cod.status = "reconciled"; },
    async confirmReconciledCodPayment(orderId, actorId) { calls.push(["paid", orderId, actorId]); return true; },
    async recordEvent(event) { calls.push(["event", event.type]); }
  };
  const notifications = { async notifyCustomer(_id, notification) { calls.push(["notification", notification.type]); } };
  const rewards = { async syncOrderSettlement(orderId, _connection, actorId) { calls.push(["rewards", orderId, actorId]); } };
  const service = new ShippingService(repository, {}, {}, notifications, transactionRunner, {}, {}, rewards);

  const result = await service.reconcileCod(61, { id: 2, role: "ADMIN" });

  assert.deepEqual(result, { status: "reconciled", replayed: false, amount: 125000 });
  assert.deepEqual(calls, [
    ["reconciled", 9, 2], ["paid", 31, 2], ["rewards", 31, 2],
    ["event", "cod_reconciled"], ["notification", "PAYMENT_CONFIRMED"]
  ]);

  const replay = await service.reconcileCod(61, { id: 2, role: "ADMIN" });
  assert.deepEqual(replay, { status: "reconciled", replayed: true, amount: 125000 });
  assert.equal(calls.length, 5, "replaying reconciliation must not settle payment, points, or notifications again");
});

test("returned goods are added to stock once, only after an admin confirms receipt", async () => {
  const shipment = { id: 61, order_id: 31, shipper_id: 8, status: "returning", order_status: "shipping" };
  const stock = { product: 4, variant: 2 };
  const movements = [];
  const calls = [];
  const repository = {
    async findShipmentOrderId() { return 31; },
    async findOrderForUpdate() { return { id: 31 }; },
    async findShipmentForUpdate() { return shipment; },
    async findCodForUpdate() { return { status: "pending" }; },
    async updateShipmentStatus(current, status) { current.status = status; },
    async updateOrderStatus(_orderId, status) { calls.push(`order:${status}`); },
    async voidPendingCod() { calls.push("void-cod"); },
    async recordEvent(event) { calls.push(event.type); },
    async reduceSold() { calls.push("reduce-sold"); }
  };
  const orderRepository = { async findDetailsByOrderId() { return [{ id: 5, productId: 1, variantId: 7, quantity: 2, productName: "Jacket", productSku: "JKT-BLK-M" }]; } };
  const inventoryRepository = {
    async lockProduct() { return { id: 1, name: "Jacket", stock: stock.product, sku: "JKT" }; },
    async lockVariant() { return { id: 7, stock: stock.variant, sku: "JKT-BLK-M", size: "M", color: "Black" }; },
    async updateStock({ variantId, stock: next }) { stock.variant = next; stock.product = next; return true; },
    async insertMovement(movement) { movements.push(movement); }
  };
  const service = new ShippingService(repository, orderRepository, inventoryRepository, {}, transactionRunner, {});
  shipment.status = "failed";
  await assert.rejects(service.receiveReturnedShipment(61, { id: 2, role: "ADMIN" }), (error) => error.code === "SHIPMENT_NOT_RETURNABLE");
  assert.equal(stock.variant, 2);

  shipment.status = "returning";
  const result = await service.receiveReturnedShipment(61, { id: 2, role: "ADMIN" });
  assert.equal(result.status, "returned");
  assert.equal(stock.variant, 4);
  assert.equal(stock.product, 4);
  assert.equal(movements.length, 1);
  assert.equal(movements[0].type, "return");
  assert.ok(calls.includes("order:cancelled"));
  assert.ok(calls.includes("void-cod"));

  const replay = await service.receiveReturnedShipment(61, { id: 2, role: "ADMIN" });
  assert.equal(replay.replayed, true);
  assert.equal(stock.variant, 4);
  assert.equal(movements.length, 1);
});

test("warehouse can confirm a customer-cancelled return without cancelling the order twice", async () => {
  const shipment = { id: 62, order_id: 32, status: "returning", order_status: "cancelled" };
  const calls = [];
  const repository = {
    async findShipmentOrderId() { return 32; },
    async findOrderForUpdate() { return { id: 32 }; },
    async findShipmentForUpdate() { return shipment; },
    async findCodForUpdate() { return { status: "void" }; },
    async updateShipmentStatus(current, status) { current.status = status; },
    async updateOrderStatus() { calls.push("order-status"); },
    async voidPendingCod() { calls.push("void-cod"); },
    async recordEvent(event) { calls.push(event.type); }
  };
  const service = new ShippingService(repository, { async findDetailsByOrderId() { return []; } }, {}, {}, transactionRunner, {});

  const result = await service.receiveReturnedShipment(62, { id: 2, role: "ADMIN" });

  assert.equal(result.status, "returned");
  assert.equal(shipment.status, "returned");
  assert.equal(calls.includes("order-status"), false);
  assert.ok(calls.includes("return_received"));
});

test("shipper can only read an assigned shipment and role middleware separates the portal", async () => {
  const service = new ShippingService({ async getShipperShipment() { return null; } }, {}, {}, {}, transactionRunner, {});
  await assert.rejects(service.getMyShipment(61, 99), (error) => error.code === "SHIPMENT_NOT_FOUND");

  const gate = authorizeRoles("SHIPPER");
  let allowed = false;
  gate({ user: { role: "SHIPPER" } }, {}, (error) => { if (error) throw error; allowed = true; });
  assert.equal(allowed, true);
  let denied;
  gate({ user: { role: "CUSTOMER" } }, {}, (error) => { denied = error; });
  assert.equal(denied.code, "ROLE_FORBIDDEN");
});

test("shipper account creation persists structured province and ward coverage", async () => {
  let created;
  const repository = {
    async createShipperAccount(payload) { created = payload; return 45; },
    async findShipperById(id) { return { id, serviceAreas: created.serviceAreas }; }
  };
  const service = new ShippingService(repository, {}, {}, {}, transactionRunner, {});
  const areas = [
    { regionLevel: "province", regionCode: "79", provinceCode: "79", regionName: "Thành phố Hồ Chí Minh", provinceName: "Thành phố Hồ Chí Minh" },
    { regionLevel: "ward", regionCode: "31150", provinceCode: "92", regionName: "Phường An Bình", provinceName: "Thành phố Cần Thơ" }
  ];

  const result = await service.createShipper({ email: "shipper@example.com", fullName: "Shipper One", password: "password-123", serviceAreas: areas });

  assert.deepEqual(created.serviceAreas, areas);
  assert.equal(created.serviceAreasProvided, true);
  assert.equal(result.id, 45);
});

test("shipper area validation rejects duplicate and overlapping province coverage", async () => {
  const service = new ShippingService({}, {}, {}, {}, transactionRunner, {});
  const base = { email: "shipper@example.com", fullName: "Shipper One", password: "password-123" };
  const areas = [
    { regionLevel: "province", regionCode: "79", provinceCode: "79", regionName: "Thành phố Hồ Chí Minh", provinceName: "Thành phố Hồ Chí Minh" },
    { regionLevel: "ward", regionCode: "26732", provinceCode: "79", regionName: "Phường 1", provinceName: "Thành phố Hồ Chí Minh" }
  ];

  await assert.rejects(service.createShipper({ ...base, serviceAreas: areas }), (error) => error.code === "INVALID_SHIPPER_SERVICE_AREAS");
  await assert.rejects(service.createShipper({ ...base, serviceAreas: [areas[1], areas[1]] }), (error) => error.code === "INVALID_SHIPPER_SERVICE_AREAS");
});
