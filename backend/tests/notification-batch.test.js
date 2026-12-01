import test from "node:test";
import assert from "node:assert/strict";
import { NotificationRepository } from "../repositories/notification.repository.js";
import { NotificationService } from "../services/notification.service.js";

test("checkout admin notifications are inserted together and keep event deduplication", async () => {
  const calls = [];
  const repository = new NotificationRepository({});
  const connection = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [{ affectedRows: 2, insertId: 10 }];
    }
  };

  const affectedRows = await repository.createMany([
    { type: "ORDER_CREATED", title: "Order", message: "New order", eventKey: "order-created:10", audience: "ADMIN", targetType: "role", role: "ADMIN" },
    { type: "PAYMENT_UPDATED", title: "Payment", message: "Waiting", eventKey: "payment-created:20", audience: "ADMIN", targetType: "role", role: "ADMIN" }
  ], connection);

  assert.equal(affectedRows, 2);
  assert.equal(calls.length, 1, "all notification writes use one database round trip");
  assert.match(calls[0].sql, /^INSERT INTO notifications/);
  assert.match(calls[0].sql, /ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID\(id\)/);
  assert.equal(calls[0].values.length, 28);
  assert.deepEqual(calls[0].values.slice(12, 14), ["order-created:10", "order-created:10"]);
  assert.deepEqual(calls[0].values.slice(26, 28), ["payment-created:20", "payment-created:20"]);
});

test("notifyAdminMany applies the same admin audience and role defaults as notifyAdmin", async () => {
  let captured;
  const service = new NotificationService({
    async createMany(payloads, connection) {
      captured = { payloads, connection };
      return payloads.length;
    }
  });
  const connection = {};

  assert.equal(await service.notifyAdminMany([{ type: "ORDER_CREATED" }], connection), 1);
  assert.deepEqual(captured, {
    payloads: [{ type: "ORDER_CREATED", audience: "ADMIN", targetType: "role", role: "ADMIN" }],
    connection
  });
});
