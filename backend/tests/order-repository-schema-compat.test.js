import assert from "node:assert/strict";
import test from "node:test";
import { OrderRepository } from "../repositories/order.repository.js";
import { AdminOrderRepository } from "../repositories/admin-order.repository.js";
import { CartRepository } from "../repositories/cart.repository.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

function createOrderClient({ hasStoreCreditColumn, order }) {
  const queries = [];
  return {
    queries,
    client: {
      getPool() {
        return {
          async execute(sql) {
            queries.push(sql);
            if (sql.includes("information_schema.columns")) {
              return [hasStoreCreditColumn ? [{ exists: 1 }] : [], []];
            }
            return [[order], []];
          }
        };
      }
    }
  };
}

const orderRow = {
  id: 17,
  order_code: "ORD-17",
  customer_id: 9,
  customer_name: "Customer",
  customer_email: "customer@example.test",
  status: "completed",
  payment_status: "paid",
  subtotal: 100,
  grand_total: 100,
  paid_amount: 100,
  store_credit_applied_amount: 25
};

test("customer order history reads legacy schemas and defaults unavailable store credit to zero", async () => {
  const capture = createOrderClient({ hasStoreCreditColumn: false, order: { ...orderRow, store_credit_applied_amount: undefined } });
  const repository = new OrderRepository(capture.client);
  const orders = await repository.findAll({
    search: { enabled: false, keyword: "" },
    filter: { customerId: 9 },
    sort: { field: "createdAt", direction: "desc" },
    pagination: { limit: 10, offset: 0 }
  });

  assert.match(capture.queries.at(-1), /0 AS store_credit_applied_amount/);
  assert.equal(orders[0].toJSON().storeCreditAppliedAmount, 0);
});

test("customer order history preserves store credit when the settlement migration is installed", async () => {
  const capture = createOrderClient({ hasStoreCreditColumn: true, order: orderRow });
  const repository = new OrderRepository(capture.client);
  const orders = await repository.findAll({
    search: { enabled: false, keyword: "" },
    filter: { customerId: 9 },
    sort: { field: "createdAt", direction: "desc" },
    pagination: { limit: 10, offset: 0 }
  });

  assert.match(capture.queries.at(-1), /store_credit_applied_amount/);
  assert.equal(orders[0].toJSON().storeCreditAppliedAmount, 25);
});

test("admin order list uses a compatible projection before exposing the order model", async () => {
  const capture = createOrderClient({ hasStoreCreditColumn: false, order: { ...orderRow, store_credit_applied_amount: undefined } });
  const repository = new AdminOrderRepository(capture.client);
  const orders = await repository.findAll({ search: "", sortBy: "createdAt", sortDirection: "desc", limit: 10, offset: 0 });

  assert.match(capture.queries.at(-1), /0 AS store_credit_applied_amount/);
  assert.equal(orders[0].toJSON().storeCreditAppliedAmount, 0);
});

test("checkout still creates regular orders when the optional settlement column is missing", async () => {
  const statements = [];
  const connection = {
    async execute(sql, params = []) {
      statements.push({ sql, params });
      if (sql.includes("information_schema.columns")) return [[], []];
      return [{ insertId: 91 }, []];
    }
  };
  const repository = new CartRepository();
  const id = await repository.createOrder({
    orderCode: "ORD-91", customerId: 9, customerName: "Customer", customerEmail: "customer@example.test",
    customerPhone: "0900000000", shippingAddress: {}, status: "pending", paymentStatus: "unpaid",
    paymentMethod: "cod", subtotal: 100, discountTotal: 0, shippingFee: 0, taxTotal: 0,
    grandTotal: 100, paidAmount: 0, storeCreditAppliedAmount: 0
  }, connection);

  assert.equal(id, 91);
  assert.doesNotMatch(statements.at(-1).sql, /store_credit_applied_amount/);
  assert.equal(statements.at(-1).params.length, 21);
});

test("checkout rejects wallet payment clearly when its database column is unavailable", async () => {
  const statements = [];
  const connection = {
    async execute(sql, params = []) {
      statements.push({ sql, params });
      return [[], []];
    }
  };
  const repository = new CartRepository();

  await assert.rejects(
    repository.createOrder({ storeCreditAppliedAmount: 25 }, connection),
    (error) => error.statusCode === 503 && error.code === "STORE_CREDIT_SCHEMA_UNAVAILABLE"
  );
  assert.equal(statements.length, 1);
});

test("wallet checkout readiness requires its tables and the order settlement column", async () => {
  const repository = new StoreCreditRepository();
  let includeTables = false;
  let includeColumn = false;
  const connection = {
    async execute(sql) {
      if (sql.includes("information_schema.tables")) {
        return [includeTables ? [
          { table_name: "customer_store_credit_wallets" },
          { table_name: "customer_store_credit_ledger" }
        ] : [], []];
      }
      return [includeColumn ? [{ exists: 1 }] : [], []];
    }
  };

  assert.equal(await repository.isSchemaAvailable(connection), false);
  includeTables = true;
  assert.equal(await repository.isSchemaAvailable(connection), false);
  includeColumn = true;
  assert.equal(await repository.isSchemaAvailable(connection), true);
});

test("wallet checkout readiness handles MySQL uppercase information_schema metadata", async () => {
  const repository = new StoreCreditRepository();
  const connection = {
    async execute(sql) {
      if (sql.includes("information_schema.tables")) {
        return [[
          { TABLE_NAME: "customer_store_credit_wallets" },
          { TABLE_NAME: "customer_store_credit_ledger" }
        ], []];
      }
      return [[{ exists: 1 }], []];
    }
  };

  assert.equal(await repository.isSchemaAvailable(connection), true);
});
