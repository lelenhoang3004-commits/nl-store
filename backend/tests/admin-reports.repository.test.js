import test from "node:test";
import assert from "node:assert/strict";
import { AdminReportsRepository } from "../repositories/admin-reports.repository.js";

test("reports revenue trend uses the requested supported grouping expression", async () => {
  let capturedSql = "";
  const repository = new AdminReportsRepository({ getPool: () => ({ async execute(sql) { capturedSql = sql; return [[], []]; } }) });
  await repository.getRevenueTrend({ dateFrom: "2026-01-01", dateTo: "2026-12-31", period: "quarter" });
  assert.match(capturedSql, /CONCAT\(YEAR\(o\.created_at\), '-Q', QUARTER\(o\.created_at\)\) AS bucket/);
  assert.match(capturedSql, /GROUP BY bucket ORDER BY MIN\(o\.created_at\) ASC/);
  assert.match(capturedSql, /o\.status = 'completed' AND o\.payment_status = 'paid'/);
});

test("reports cost query only sums captured unit costs and leaves missing costs distinguishable", async () => {
  let capturedSql = "";
  let capturedParams;
  const repository = new AdminReportsRepository({ getPool: () => ({ async execute(sql, params) { capturedSql = sql; capturedParams = params; return [[{ totalUnits: 5, costedUnits: 3, cost: 120 }], []]; } }) });
  const rows = await repository.getCostPerformance("2026-12-01", "2026-12-04");
  assert.match(capturedSql, /od\.unit_cost_snapshot IS NOT NULL/);
  assert.match(capturedSql, /SUM\(CASE WHEN od\.unit_cost_snapshot IS NOT NULL THEN od\.quantity \* od\.unit_cost_snapshot ELSE 0 END\)/);
  assert.deepEqual(capturedParams, ["2026-12-01", "2026-12-04"]);
  assert.equal(Number(rows.costedUnits) < Number(rows.totalUnits), true);
});

test("reports schema capability check identifies unapplied optional migrations without querying their tables", async () => {
  const repository = new AdminReportsRepository({ getPool: () => ({ async execute(sql) {
    if (sql.includes("information_schema.tables")) return [[{ name: "shipments" }, { name: "shipment_cod_collections" }], []];
    return [[], []];
  } }) });
  assert.deepEqual(await repository.getCapabilities(), {
    shipments: true, unitCostSnapshot: false, supplierReceipts: false, returnRequests: false, returnRefunds: false
  });
});

test("operations reports stay unavailable instead of querying tables from unapplied migrations", async () => {
  let executedQueries = 0;
  const repository = new AdminReportsRepository({ getPool: () => ({ async execute(sql) {
    executedQueries += 1;
    if (sql.includes("information_schema.tables")) return [[], []];
    if (sql.includes("information_schema.columns")) return [[], []];
    throw new Error("Optional report query must be skipped when its schema is absent.");
  } }) });
  const report = await repository.getReport({ dateFrom: "2026-12-01", dateTo: "2026-12-04", previousFrom: "2026-11-27", previousTo: "2026-11-30", period: "day", section: "operations" });
  assert.equal(report.shipments, null);
  assert.equal(report.cod, null);
  assert.equal(report.returns, null);
  assert.equal(executedQueries, 2);
});
