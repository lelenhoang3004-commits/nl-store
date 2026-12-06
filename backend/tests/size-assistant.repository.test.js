import test from "node:test";
import assert from "node:assert/strict";
import { SizeAssistantRepository } from "../repositories/size-assistant.repository.js";

function makeRepository(responses = []) {
  const calls = [];
  const executor = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      return responses.shift() || [[]];
    }
  };
  return { repository: new SizeAssistantRepository({ getPool: () => executor }), calls };
}

test("size-chart queries use non-reserved aliases and parse TiDB JSON rows", async () => {
  const chartRows = [{ size: "M", body: { chest: { min: 88, max: 96 } } }];
  const { repository, calls } = makeRepository([[[{
    id: 12,
    scopeType: "product",
    scopeValue: "11",
    gender: "unisex",
    measurementType: "body",
    unit: "cm",
    chartRows: JSON.stringify(chartRows)
  }]]]);

  const result = await repository.findChartForProduct(11, "unisex");

  assert.deepEqual(result.rows, chartRows);
  assert.match(calls[0].sql, /rows_json AS chartRows/);
  assert.match(calls[0].sql, /CAST\(c\.scope_value AS UNSIGNED\) = p\.id/);
  assert.match(calls[0].sql, /COLLATE utf8mb4_general_ci/);
  assert.deepEqual(calls[0].params, ["unisex", 11, "unisex"]);
});

test("size-chart directory interpolates only its bounded numeric limit for TiDB", async () => {
  const { repository, calls } = makeRepository([[[{ total: 1 }]], [[{
    id: 12,
    scopeType: "product",
    scopeValue: "11",
    gender: "unisex",
    measurementType: "body",
    unit: "cm",
    chartRows: "[]",
    status: "active"
  }]]]);

  const result = await repository.listCharts({ search: "Áo", limit: 25 });

  assert.equal(result.total, 1);
  assert.match(calls[1].sql, /LIMIT 25$/);
  assert.equal(calls[1].sql.includes("LIMIT ?"), false);
  assert.deepEqual(calls[1].params, ["%Áo%", "%Áo%", "%Áo%", "%Áo%"]);
  assert.deepEqual(result.items[0].rows, []);
});
