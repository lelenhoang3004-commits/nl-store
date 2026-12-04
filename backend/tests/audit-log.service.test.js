import test from "node:test";
import assert from "node:assert/strict";
import { AuditLogRepository } from "../repositories/audit-log.repository.js";
import { AuditLogService } from "../services/audit-log.service.js";

test("audit writer removes credentials and sensitive field values", async () => {
  let inserted;
  const repository = new AuditLogRepository({ getPool: () => ({ execute: async () => [{ insertId: 9 }] }) });
  const connection = { execute: async (_sql, params) => { inserted = params; return [{ insertId: 9 }]; } };

  await repository.recordEvent({
    actorId: 4, actorRole: "ADMIN", module: "auth", action: "login.failure",
    summary: "Rejected password=topsecret Bearer abc123",
    changes: { status: "failed", password: "plain", accessToken: "abc", note: "otp:123456" }
  }, connection);

  assert.equal(inserted[0], 4);
  assert.match(inserted[9], /password=\[REDACTED\]/);
  assert.doesNotMatch(inserted[9], /topsecret|abc123/);
  assert.deepEqual(JSON.parse(inserted[10]), { status: "failed", note: "otp=[REDACTED]" });
});

test("audit search rejects invalid calendar dates and unknown filter values", async () => {
  const repository = { list: async () => ({ items: [], totalItems: 0 }) };
  const service = new AuditLogService(repository);

  await assert.rejects(service.list({ dateFrom: "2026-02-30" }), { code: "INVALID_AUDIT_LOG_FILTER" });
  await assert.rejects(service.list({ action: "user.supreme_admin" }), { code: "INVALID_AUDIT_LOG_FILTER" });
});

test("audit search passes account, action and date filters to the repository", async () => {
  let received;
  const repository = {
    list: async (query) => { received = query; return { items: [], totalItems: 0 }; }
  };
  const service = new AuditLogService(repository);

  const result = await service.list({ page: "2", limit: "10", actorId: "31", action: "shipping.assign", dateFrom: "2026-12-01", dateTo: "2026-12-04" });

  assert.equal(received.actorId, 31);
  assert.equal(received.action, "shipping.assign");
  assert.equal(received.dateFrom, "2026-12-01");
  assert.equal(received.dateTo, "2026-12-04");
  assert.equal(result.pagination.page, 2);
});

test("audit date ranges use Vietnam calendar days against UTC database timestamps", async () => {
  let params;
  const repository = new AuditLogRepository({ getPool: () => ({ execute: async (_sql, values) => { params = values; return [[{ total: 0, security: 0, commerce: 0, alerts: 0 }]]; } }) });

  await repository.getSummary({ dateFrom: "2026-12-04", dateTo: "2026-12-04" });

  assert.deepEqual(params, ["2026-12-03 17:00:00", "2026-12-04 17:00:00"]);
});
