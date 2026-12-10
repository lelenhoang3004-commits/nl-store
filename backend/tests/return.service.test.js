import assert from "node:assert/strict";
import test from "node:test";
import { ReturnService } from "../services/return.service.js";

function createExchangeHarness({
  stock = 5,
  failAfterMovement = false,
  requestStatus = "inspected",
  taskStatus = "failed",
  exchangeDueAmount = 0,
  exchangePaymentStatus = "not_required",
  existingExchangeOrder = false
} = {}) {
  let currentStock = stock;
  const movements = [];
  const request = {
    id: 4, order_id: 31, request_type: "exchange", status: requestStatus, request_code: "RT-31",
    exchange_due_amount: exchangeDueAmount, exchange_payment_status: exchangePaymentStatus,
    exchange_order_id: existingExchangeOrder ? 91 : null
  };
  const task = { id: 12, task_type: "exchange_delivery", status: taskStatus, shipper_id: 8, inventory_issued_at: null, attempt_count: 1 };
  const calls = [];
  const exchangeOrders = new Map(existingExchangeOrder
    ? [[request.id, { id: 91, orderCode: "EX-RT-31", status: "confirmed" }]]
    : []);
  const events = [];
  let ensureExchangeOrderCalls = 0;
  const connection = { async execute(sql) {
    return sql.includes("FROM return_logistics_tasks") ? [[task], []] : [[], []];
  } };
  const repository = {
    async lockRequest() { return request; },
    async getActiveShipper(id) { return id === 8 ? { id, full_name: "Shipper" } : null; },
    async getRequestItemsForUpdate() { return [{ id: 10, order_detail_id: 7, order_id: 31, product_id: 1, replacement_product_id: 2, replacement_variant_id: 9, quantity_received: 2, replacement_name_snapshot: "Áo mới", replacement_sku_snapshot: "NEW-09", replacement_size_snapshot: "M", replacement_color_snapshot: "Navy" }]; },
    async ensureExchangeChildOrder() {
      ensureExchangeOrderCalls += 1;
      const existing = exchangeOrders.get(request.id);
      if (existing) return { ...existing, created: false };
      const created = { id: 92, orderCode: "EX-RT-31", status: "confirmed" };
      exchangeOrders.set(request.id, created);
      request.exchange_order_id = created.id;
      return { ...created, created: true };
    },
    async createOrReassignTask() { task.status = "assigned"; task.attempt_count += 1; task.inventory_issued_at = null; calls.push("assigned"); return task.id; },
    async lockTask() { return task; },
    async markInventoryIssued() {
      if (failAfterMovement) { failAfterMovement = false; throw new Error("ledger transaction failed"); }
      task.inventory_issued_at = new Date(); calls.push("issued");
    },
    async updateRequestStatus(_id, _from, to) { request.status = to; calls.push(`request:${to}`); },
    async recordTaskAssignment() { calls.push("assignment-event"); },
    async recordEvent(event) { events.push(event); },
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
    const snapshot = {
      stock: currentStock,
      movements: structuredClone(movements),
      request: structuredClone(request),
      task: structuredClone(task),
      exchangeOrders: structuredClone([...exchangeOrders]),
      events: structuredClone(events)
    };
    try { return await callback(connection); }
    catch (error) {
      currentStock = snapshot.stock;
      movements.splice(0, movements.length, ...snapshot.movements);
      Object.assign(request, snapshot.request);
      Object.assign(task, snapshot.task);
      exchangeOrders.clear();
      for (const [requestId, order] of snapshot.exchangeOrders) exchangeOrders.set(requestId, order);
      events.splice(0, events.length, ...snapshot.events);
      throw error;
    }
  };
  return {
    service: new ReturnService(repository, inventory, {}, transactionRunner),
    getStock: () => currentStock,
    movements, request, task, calls, exchangeOrders, events,
    getEnsureExchangeOrderCalls: () => ensureExchangeOrderCalls
  };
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
  assert.equal(harness.exchangeOrders.size, 1);
  assert.equal(harness.request.exchange_order_id, 92);
  assert.equal(harness.events.filter((event) => event.type === "exchange_order_created").length, 1);
  assert.equal(result.request.status, "exchange_delivery_assigned");
});

test("exchange retry reuses its child order after the previous replacement is returned", async () => {
  const harness = createExchangeHarness({ stock: 5, taskStatus: "returned", existingExchangeOrder: true });
  const result = await harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" });

  assert.equal(harness.getStock(), 3);
  assert.equal(harness.task.attempt_count, 2);
  assert.equal(harness.exchangeOrders.size, 1);
  assert.equal(harness.request.exchange_order_id, 91);
  assert.equal(harness.events.filter((event) => event.type === "exchange_order_created").length, 0);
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
  assert.equal(harness.exchangeOrders.size, 0);
  assert.equal(harness.events.length, 0);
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
  assert.equal(harness.exchangeOrders.size, 0);
  assert.equal(harness.events.length, 0);
  assert.equal(harness.request.status, "inspected");
  assert.equal(harness.task.inventory_issued_at, null);
  assert.equal(harness.task.attempt_count, 1);
});

test("exchange assignment can retry after rollback without duplicating its child order or stock movement", async () => {
  const harness = createExchangeHarness({ stock: 5, failAfterMovement: true });

  await assert.rejects(
    harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" }),
    /ledger transaction failed/
  );
  assert.equal(harness.exchangeOrders.size, 0);
  assert.equal(harness.getStock(), 5);
  assert.equal(harness.movements.length, 0);

  const result = await harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" });

  assert.equal(result.request.status, "exchange_delivery_assigned");
  assert.equal(harness.getStock(), 3);
  assert.equal(harness.movements.length, 1);
  assert.equal(harness.exchangeOrders.size, 1);
  assert.equal(harness.events.filter((event) => event.type === "exchange_order_created").length, 1);
  assert.equal(harness.getEnsureExchangeOrderCalls(), 2);
});

test("exchange delivery cannot create an order or ship before a due amount is paid", async () => {
  const harness = createExchangeHarness({ exchangeDueAmount: 250000, exchangePaymentStatus: "pending" });

  await assert.rejects(
    harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" }),
    (error) => error.code === "EXCHANGE_PAYMENT_REQUIRED"
  );

  assert.equal(harness.getEnsureExchangeOrderCalls(), 0);
  assert.equal(harness.exchangeOrders.size, 0);
  assert.equal(harness.getStock(), 5);
  assert.equal(harness.movements.length, 0);
  assert.equal(harness.request.status, "inspected");
});

test("replaying an assigned exchange delivery cannot create another order or decrement stock twice", async () => {
  const harness = createExchangeHarness({ stock: 5 });
  await harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" });

  await assert.rejects(
    harness.service.assignExchangeDelivery(4, { shipperId: 8 }, { id: 2, role: "ADMIN" }),
    (error) => error.code === "EXCHANGE_NOT_READY"
  );

  assert.equal(harness.getStock(), 3);
  assert.equal(harness.movements.length, 1);
  assert.equal(harness.exchangeOrders.size, 1);
  assert.equal(harness.getEnsureExchangeOrderCalls(), 1);
});

function createStoreCreditSurplusHarness({ failSurplusStatusUpdate = false } = {}) {
  const state = {
    balance: 0,
    ledger: new Map(),
    requestStatus: "exchange_delivery_in_progress",
    surplusStatus: "pending",
    taskStatus: "picked_up",
    childOrderStatus: "shipping",
    events: []
  };
  const request = {
    id: 4, order_id: 31, request_type: "exchange", status: "exchange_delivery_in_progress",
    request_code: "RT-31", customer_id: 17, exchange_order_id: 91,
    exchange_surplus_amount: 75000, exchange_surplus_method: "store_credit"
  };
  const task = { id: 12, task_type: "exchange_delivery", status: "picked_up", shipper_id: 8, proof_image_url: "local-qa://proof" };
  const connection = { async execute() { return [[{ request_id: 4 }], []]; } };
  const repository = {
    async getTaskRequestId() { return 4; },
    async lockRequest() { request.status = state.requestStatus; return request; },
    async lockTask() { task.status = state.taskStatus; return task; },
    async updateTask(_id, status) { state.taskStatus = status; task.status = status; },
    async insertTaskEvent(event) { state.events.push(`task:${event.type}`); },
    async updateExchangeChildOrderStatus(_id, status) { state.childOrderStatus = status; },
    async updateRequestStatus(_id, _from, status) { state.requestStatus = status; request.status = status; },
    async recordEvent(event) { state.events.push(event.type); },
    async updateExchangeSurplusStatus(_id, status) {
      state.surplusStatus = status;
      if (failSurplusStatusUpdate) throw new Error("surplus status write failed");
    }
  };
  const transactionRunner = async (callback) => {
    const snapshot = structuredClone(state);
    try { return await callback(connection); }
    catch (error) { Object.assign(state, snapshot); request.status = snapshot.requestStatus; task.status = snapshot.taskStatus; throw error; }
  };
  const storeCreditRepository = {
    async applyDelta(args) {
      if (!state.ledger.has(args.idempotencyKey)) {
        state.balance += Number(args.amountDelta);
        state.ledger.set(args.idempotencyKey, { ...args });
      }
    }
  };
  const service = new ReturnService(repository, {}, {}, transactionRunner);
  service.storeCreditRepository = storeCreditRepository;
  return { service, state };
}

test("exchange surplus is credited to Store Credit once and cannot be repeated", async () => {
  const harness = createStoreCreditSurplusHarness();
  const result = await harness.service.updateShipperTask(12, { status: "delivered" }, { id: 8, role: "SHIPPER" });

  assert.equal(result.status, "delivered");
  assert.equal(harness.state.balance, 75000);
  assert.equal(harness.state.ledger.size, 1);
  assert.equal(harness.state.ledger.get("exchange-surplus:4:store-credit").amountDelta, 75000);
  assert.equal(harness.state.surplusStatus, "credited");

  await assert.rejects(harness.service.updateShipperTask(12, { status: "delivered" }, { id: 8, role: "SHIPPER" }), (error) => error.code === "RETURN_TASK_TRANSITION_INVALID");
  assert.equal(harness.state.balance, 75000);
  assert.equal(harness.state.ledger.size, 1);
});

test("Store Credit exchange surplus and delivery state roll back together on failure", async () => {
  const harness = createStoreCreditSurplusHarness({ failSurplusStatusUpdate: true });

  await assert.rejects(harness.service.updateShipperTask(12, { status: "delivered" }, { id: 8, role: "SHIPPER" }), /surplus status write failed/);

  assert.equal(harness.state.balance, 0);
  assert.equal(harness.state.ledger.size, 0);
  assert.equal(harness.state.surplusStatus, "pending");
  assert.equal(harness.state.requestStatus, "exchange_delivery_in_progress");
  assert.equal(harness.state.taskStatus, "picked_up");
  assert.equal(harness.state.childOrderStatus, "shipping");
  assert.deepEqual(harness.state.events, []);
});

function createRefundCompletionHarness({ paidAmount = 1000, refunds, requests, failPaymentUpdate = false } = {}) {
  const refundRows = new Map(refunds.map((refund) => [refund.id, { method: "bank_transfer", ...refund }]));
  const requestRows = new Map(requests.map((request) => [request.id, {
    order_id: 31, request_type: "refund", status: "refund_prepared", payment_status: "paid",
    paid_amount: paidAmount, grand_total: paidAmount, ...request
  }]));
  const state = { orderPaymentStatus: "paid", calls: [], deletedUploads: [], rewards: [] };
  const connection = {};
  const repository = {
    async getRefund(refundId) {
      const refund = refundRows.get(refundId);
      const request = refund && requestRows.get(refund.request_id);
      state.calls.push("preview-refund-target");
      return refund && request ? { id: refundId, request_id: refund.request_id, order_id: request.order_id } : null;
    },
    async lockOrder(orderId) {
      state.calls.push(`lock-order:${orderId}`);
      return { id: orderId };
    },
    async findRefundForUpdate(refundId) {
      state.calls.push("lock-refund");
      const refund = refundRows.get(refundId);
      const request = refund && requestRows.get(refund.request_id);
      return refund && request ? { ...refund, order_id: request.order_id, request_type: request.request_type } : null;
    },
    async lockRequest(requestId) { state.calls.push("lock-request"); return requestRows.get(requestId) || null; },
    async sumCompletedRefunds(orderId) {
      state.calls.push("sum-completed");
      return [...refundRows.values()].reduce((sum, refund) => {
        const request = requestRows.get(refund.request_id);
        return sum + (request?.order_id === orderId && refund.status === "completed" ? Number(refund.amount) : 0);
      }, 0);
    },
    async updateRefundCompleted(refundId, values) {
      state.calls.push("mark-completed");
      Object.assign(refundRows.get(refundId), { status: "completed", transaction_reference: values.reference, proof_url: values.proofUrl });
    },
    async updateRefundOrderPayment(orderId, status) {
      state.calls.push("update-order-payment");
      if (failPaymentUpdate) throw new Error("payment history write failed");
      state.orderPaymentStatus = status;
    },
    async updateRequestStatus(requestId, _from, status) {
      state.calls.push("update-request-status");
      requestRows.get(requestId).status = status;
    },
    async applyCompletedRefund() {},
    async updateExchangeSurplusStatus() {},
    async recordEvent(event) { state.calls.push(`event:${event.type}`); },
    async getRequest(requestId) { return requestRows.get(requestId) || null; },
    async listRequestItems() { return []; },
    async listMedia() { return []; },
    async listEvents() { return []; },
    async listTasks() { return []; },
    async listRefunds(requestId) { return [...refundRows.values()].filter((refund) => refund.request_id === requestId); }
  };
  let transactionQueue = Promise.resolve();
  const transactionRunner = async (callback) => {
    const previous = transactionQueue;
    let release;
    transactionQueue = new Promise((resolve) => { release = resolve; });
    await previous;
    const refundSnapshot = structuredClone([...refundRows]);
    const requestSnapshot = structuredClone([...requestRows]);
    const paymentSnapshot = state.orderPaymentStatus;
    const callsSnapshot = [...state.calls];
    try {
      return await callback(connection);
    } catch (error) {
      refundRows.clear();
      requestRows.clear();
      for (const [id, refund] of refundSnapshot) refundRows.set(id, refund);
      for (const [id, request] of requestSnapshot) requestRows.set(id, request);
      state.orderPaymentStatus = paymentSnapshot;
      state.calls.splice(0, state.calls.length, ...callsSnapshot);
      throw error;
    } finally {
      release();
    }
  };
  const uploadService = {
    async createReturnMediaPayload(_file) { return { url: "local-qa://refund-proof", objectKey: "qa/refund-proof" }; },
    async deleteReturnMedia(key) { state.deletedUploads.push(key); }
  };
  const rewardsService = { async applyCompletedRefund(args) { state.rewards.push(args); } };
  return {
    service: new ReturnService(repository, {}, uploadService, transactionRunner, rewardsService),
    state, refundRows, requestRows,
    async complete(refundId, reference = `BANK-${refundId}-001`) {
      return this.service.completeRefund(refundId, { transactionReference: reference }, { id: 9, role: "ADMIN" }, {
        originalname: "qa-proof.png", mimetype: "image/png", size: 8,
        buffer: Buffer.from("89504e470d0a1a0a", "hex")
      });
    }
  };
}

test("refund completion excludes its prepared amount from completed balance and allows the paid remainder", async () => {
  const harness = createRefundCompletionHarness({
    refunds: [
      { id: 20, request_id: 4, amount: 400, status: "completed", transaction_reference: "BANK-OLD-001" },
      { id: 21, request_id: 5, amount: 600, status: "prepared" }
    ],
    requests: [{ id: 4, status: "resolved" }, { id: 5 }]
  });

  const result = await harness.complete(21);

  assert.equal(result.replayed, false);
  assert.equal(harness.refundRows.get(21).status, "completed");
  assert.equal(harness.state.orderPaymentStatus, "refunded");
  assert.equal(harness.requestRows.get(5).status, "resolved");
  assert.deepEqual(harness.state.calls.slice(0, 7), ["preview-refund-target", "lock-order:31", "lock-refund", "lock-request", "sum-completed", "mark-completed", "update-order-payment"]);
  assert.equal(harness.state.rewards.length, 1);
});

test("partial refunds can complete in sequence up to the received amount and replays do not repeat ledger work", async () => {
  const harness = createRefundCompletionHarness({
    refunds: [
      { id: 31, request_id: 7, amount: 250, status: "prepared" },
      { id: 32, request_id: 8, amount: 750, status: "prepared" }
    ],
    requests: [{ id: 7 }, { id: 8 }]
  });

  await harness.complete(31, "BANK-PART-001");
  assert.equal(harness.state.orderPaymentStatus, "paid");
  const result = await harness.complete(32, "BANK-PART-002");
  const replay = await harness.complete(32, "BANK-PART-002");

  assert.equal(result.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(harness.state.orderPaymentStatus, "refunded");
  assert.equal(harness.state.rewards.length, 2);
  assert.equal(harness.state.deletedUploads.length, 1);
  assert.equal([...harness.refundRows.values()].filter((refund) => refund.status === "completed").reduce((sum, refund) => sum + refund.amount, 0), 1000);
});

test("refund completion rejects amounts above the remaining received balance without recording them", async () => {
  const harness = createRefundCompletionHarness({
    refunds: [
      { id: 40, request_id: 9, amount: 500, status: "completed" },
      { id: 41, request_id: 10, amount: 501, status: "prepared" }
    ],
    requests: [{ id: 9, status: "resolved" }, { id: 10 }]
  });

  await assert.rejects(harness.complete(41), (error) => error.code === "RETURN_REFUND_AMOUNT_EXCEEDED");

  assert.equal(harness.refundRows.get(41).status, "prepared");
  assert.equal(harness.state.orderPaymentStatus, "paid");
  assert.equal(harness.state.rewards.length, 0);
  assert.deepEqual(harness.state.deletedUploads, ["qa/refund-proof"]);
});

test("concurrent prepared refunds serialize against one order balance", async () => {
  const harness = createRefundCompletionHarness({
    refunds: [
      { id: 51, request_id: 11, amount: 700, status: "prepared" },
      { id: 52, request_id: 12, amount: 700, status: "prepared" }
    ],
    requests: [{ id: 11 }, { id: 12 }]
  });

  const results = await Promise.allSettled([harness.complete(51), harness.complete(52)]);

  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(results.filter((item) => item.status === "rejected" && item.reason.code === "RETURN_REFUND_AMOUNT_EXCEEDED").length, 1);
  assert.equal([...harness.refundRows.values()].filter((refund) => refund.status === "completed").reduce((sum, refund) => sum + refund.amount, 0), 700);
  assert.equal(harness.state.rewards.length, 1);
});

test("a failure after refund status update rolls back the refund and order payment state", async () => {
  const harness = createRefundCompletionHarness({
    refunds: [{ id: 61, request_id: 13, amount: 1000, status: "prepared" }],
    requests: [{ id: 13 }], failPaymentUpdate: true
  });

  await assert.rejects(harness.complete(61), /payment history write failed/);

  assert.equal(harness.refundRows.get(61).status, "prepared");
  assert.equal(harness.state.orderPaymentStatus, "paid");
  assert.equal(harness.requestRows.get(13).status, "refund_prepared");
  assert.equal(harness.state.rewards.length, 0);
  assert.deepEqual(harness.state.deletedUploads, ["qa/refund-proof"]);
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
