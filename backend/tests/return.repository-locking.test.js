import assert from "node:assert/strict";
import test from "node:test";
import { ReturnRepository } from "../repositories/return.repository.js";

test("return request locking uses a current locking read without a prior snapshot read", async () => {
  const statements = [];
  const connection = {
    async execute(sql, params) {
      statements.push({ sql, params });
      return [[{ id: 4, order_id: 31 }], []];
    }
  };
  const repository = new ReturnRepository();
  repository.getRequestDetailSelect = async () => "SELECT r.id, r.order_id FROM return_requests r JOIN orders o ON o.id = r.order_id";

  const result = await repository.lockRequest(4, connection);

  assert.equal(result.id, 4);
  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /WHERE r\.id = \? LIMIT 1 FOR UPDATE$/);
  assert.deepEqual(statements[0].params, [4]);
});

test("completed refund totals use a current locking read and sum committed rows", async () => {
  const statements = [];
  const connection = {
    async execute(sql, params) {
      statements.push({ sql, params });
      return [[{ amount: "125.25" }, { amount: "74.75" }], []];
    }
  };
  const repository = new ReturnRepository();

  const total = await repository.sumCompletedRefunds(31, connection);

  assert.equal(total, 200);
  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /SELECT rf\.amount/);
  assert.match(statements[0].sql, /rf\.status = 'completed' FOR UPDATE$/);
  assert.deepEqual(statements[0].params, [31]);
});

test("refund completion order lock can be acquired before refund/request locks", async () => {
  const statements = [];
  const connection = {
    async execute(sql, params) {
      statements.push({ sql, params });
      return [[{ id: 31 }], []];
    }
  };
  const repository = new ReturnRepository();

  const order = await repository.lockOrder(31, connection);

  assert.equal(order.id, 31);
  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /FROM orders WHERE id = \? AND deleted_at IS NULL LIMIT 1 FOR UPDATE$/);
  assert.deepEqual(statements[0].params, [31]);
});
