import test from "node:test";
import assert from "node:assert/strict";
import { RewardsRepository } from "../repositories/rewards.repository.js";

function makeRepository() {
  const calls = [];
  const executor = {
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("COUNT(*) AS total")) return [[{ total: 1 }]];
      return [[{
        id: 17,
        full_name: "Test Customer",
        email: "customer@example.test",
        phone: null,
        tier_code: "member",
        lifetime_spend: 0,
        available_points: 0,
        pending_points: 0
      }]];
    }
  };
  return { repository: new RewardsRepository({ getPool: () => executor }), calls };
}

test("Rewards member pagination uses TiDB-compatible bounded LIMIT/OFFSET", async () => {
  const { repository, calls } = makeRepository();

  const result = await repository.listMembers({ page: 2, limit: 12, search: "customer", tier: "gold" });

  assert.equal(result.total, 1);
  assert.equal(result.items.length, 1);
  assert.match(calls[0].sql, /LIMIT 12 OFFSET 12$/);
  assert.deepEqual(calls[0].params, ["%customer%", "%customer%", "%customer%", "%customer%", "gold"]);
  assert.deepEqual(calls[1].params, calls[0].params);
});

test("Rewards member pagination clamps hostile and oversized values before SQL interpolation", async () => {
  const { repository, calls } = makeRepository();

  await repository.listMembers({ page: "1; DROP TABLE users", limit: 1000 });

  assert.match(calls[0].sql, /LIMIT 100 OFFSET 0$/);
  assert.equal(calls[0].sql.includes("DROP TABLE"), false);
  assert.deepEqual(calls[0].params, []);
});
