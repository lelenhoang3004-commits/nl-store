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

test("Rewards ledger pagination uses TiDB-compatible bounded LIMIT/OFFSET", async () => {
  const { repository, calls } = makeRepository();

  const result = await repository.getLedger(17, { page: 2, limit: 12 });

  assert.equal(result.total, 1);
  assert.match(calls[0].sql, /LIMIT 12 OFFSET 12$/);
  assert.deepEqual(calls[0].params, [17]);
  assert.deepEqual(calls[1].params, [17]);
});

test("Rewards ledger pagination clamps hostile and oversized values before SQL interpolation", async () => {
  const { repository, calls } = makeRepository();

  await repository.getLedger(17, { page: "1; DROP TABLE users", limit: 500 });

  assert.match(calls[0].sql, /LIMIT 50 OFFSET 0$/);
  assert.equal(calls[0].sql.includes("DROP TABLE"), false);
  assert.deepEqual(calls[0].params, [17]);
});

test("customer tier lookup reads the persisted membership row without loading the full Rewards wallet", async () => {
  const { repository, calls } = makeRepository();
  const connection = { execute: (...args) => repository.client.getPool().execute(...args) };

  const tier = await repository.getMembershipTier(17, connection);

  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /^INSERT IGNORE INTO loyalty_accounts/);
  assert.match(calls[1].sql, /FROM loyalty_accounts a LEFT JOIN loyalty_tiers t/);
  assert.deepEqual(calls[1].params, [17]);
  assert.equal(tier.tier_code, "member");
});

test("lifetime spend uses paid completed purchases, subtracts completed refunds, and waits for COD reconciliation", async () => {
  const { repository, calls } = makeRepository();

  await repository.calculateLifetimeSpend(17);

  assert.deepEqual(calls[0].params, [17]);
  assert.match(calls[0].sql, /o\.customer_id = \?/);
  assert.match(calls[0].sql, /o\.status = 'completed' AND o\.payment_status = 'paid'/);
  assert.match(calls[0].sql, /cod\.status = 'reconciled'/);
  assert.match(calls[0].sql, /cod\.status = 'collected'/);
  assert.match(calls[0].sql, /return_refunds rr.*rr\.status = 'completed'/s);
  assert.match(calls[0].sql, /loyalty_eligible_amount/);
  assert.match(calls[0].sql, /COALESCE\(o\.subtotal, 0\) - COALESCE\(o\.discount_total, 0\)/);
  assert.doesNotMatch(calls[0].sql, /paid_amount/);
  assert.match(calls[0].sql, /COALESCE\(SUM\(GREATEST\(0,[\s\S]*eligible\.refunded_amount\)\)\), 0\) AS lifetime_spend/);
});

test("membership refresh re-derives stored lifetime spend and tier without touching reward ledger", async () => {
  const { repository, calls } = makeRepository();

  await repository.refreshAllAccountMemberships({ execute: (...args) => repository.client.getPool().execute(...args) });

  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /^INSERT IGNORE INTO loyalty_accounts/);
  assert.match(calls[0].sql, /UPPER\(role\) = 'CUSTOMER'/);
  assert.match(calls[1].sql, /^UPDATE loyalty_accounts a/);
  assert.match(calls[1].sql, /UPDATE loyalty_accounts a[\s\S]*LEFT JOIN/);
  assert.match(calls[1].sql, /loyalty_tiers/);
  assert.match(calls[1].sql, /shipment_cod_collections/);
  assert.match(calls[1].sql, /return_refunds/);
});
