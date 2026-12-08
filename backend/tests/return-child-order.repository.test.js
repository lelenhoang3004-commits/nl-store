import assert from "node:assert/strict";
import test from "node:test";
import { ReturnRepository } from "../repositories/return.repository.js";

function createConnection() {
  const state = { orders: [], details: [], transactions: [], histories: [], requestOrderId: null, queries: [] };
  const connection = {
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
      state.queries.push({ normalized, params });
      if (normalized.includes("from information_schema.columns")) return [[{ exists: 1 }], []];
      if (normalized.startsWith("select id, order_code, status from orders where exchange_return_request_id")) {
        const existing = state.orders.find((order) => order.exchangeReturnRequestId === Number(params[0]));
        return [existing ? [{ id: existing.id, order_code: existing.orderCode, status: existing.status }] : [], []];
      }
      if (normalized.startsWith("select p.thumbnail_url")) {
        return [[{ thumbnail_url: "/qa.png", cost_price: 20000, variant_cost: 25000 }], []];
      }
      if (normalized.startsWith("insert into orders")) {
        const order = {
          id: state.orders.length + 1,
          orderCode: params[0],
          exchangeReturnRequestId: Number(params[2]),
          parentOrderId: Number(params[1]),
          status: "confirmed",
          params
        };
        state.orders.push(order);
        return [{ insertId: order.id, affectedRows: 1 }, []];
      }
      if (normalized.startsWith("insert into order_details")) {
        state.details.push(params);
        return [{ insertId: state.details.length, affectedRows: 1 }, []];
      }
      if (normalized.startsWith("insert into order_transactions")) {
        state.transactions.push(params);
        return [{ insertId: state.transactions.length, affectedRows: 1 }, []];
      }
      if (normalized.startsWith("insert into order_histories")) {
        state.histories.push(params);
        return [{ insertId: state.histories.length, affectedRows: 1 }, []];
      }
      if (normalized.startsWith("update return_requests set exchange_order_id = ?")) {
        state.requestOrderId = Number(params[0]);
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 1 }, []];
    }
  };
  return { connection, state };
}

const request = {
  id: 4, order_id: 31, order_code: "NL-31", request_code: "RT-31", customer_id: 17,
  customer_name: "QA Customer", customer_email: "qa@example.invalid", customer_phone: "0000000000",
  shipping_address: { detailAddress: "QA" }, exchange_due_amount: 25000,
  exchange_payment_status: "paid", exchange_payment_method: "bank_transfer",
  exchange_payment_reference: "QA-REF", payment_method: "cod"
};

const item = {
  quantity_received: 1, replacement_product_id: 9, replacement_variant_id: 91,
  replacement_unit_price_snapshot: 100000, replacement_name_snapshot: "QA replacement",
  replacement_sku_snapshot: "QA-91", replacement_size_snapshot: "M", replacement_color_snapshot: "Navy"
};

test("repository creates one traceable child order with only the exchange due on its payment ledger", async () => {
  const { connection, state } = createConnection();
  const repository = new ReturnRepository();

  const first = await repository.ensureExchangeChildOrder(request, item, 2, connection);
  const retry = await repository.ensureExchangeChildOrder(request, item, 2, connection);

  assert.deepEqual(first, { id: 1, orderCode: "EX-RT-31", status: "confirmed", created: true });
  assert.deepEqual(retry, { id: 1, orderCode: "EX-RT-31", status: "confirmed", created: false });
  assert.equal(state.orders.length, 1);
  assert.equal(state.details.length, 1);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.histories.length, 1);
  assert.equal(state.requestOrderId, 1);
  assert.equal(state.orders[0].params[9], 100000, "child order merchandise total is the replacement value");
  assert.equal(state.orders[0].params[10], 75000, "original order credit reduces the child order total");
  assert.equal(state.orders[0].params[11], 25000, "child order payable is only the additional amount");
  assert.equal(state.orders[0].params[12], 25000, "only the additional amount is marked paid");
  assert.equal(state.transactions[0][3], 25000, "payment ledger records the additional amount exactly once");
});

test("repository refuses an unpaid exchange due before creating a child order", async () => {
  const { connection, state } = createConnection();
  const repository = new ReturnRepository();

  await assert.rejects(
    repository.ensureExchangeChildOrder({ ...request, exchange_payment_status: "pending" }, item, 2, connection),
    (error) => error.code === "EXCHANGE_PAYMENT_REQUIRED"
  );

  assert.equal(state.orders.length, 0);
  assert.equal(state.details.length, 0);
  assert.equal(state.transactions.length, 0);
});
