import test from "node:test";
import assert from "node:assert/strict";
import { RewardsService } from "../services/rewards.service.js";

const policy = {
  settings: { isEnabled: true, pointValueVnd: 100, maxRedemptionPercent: 20, pointExpiryDays: 365 },
  tiers: [
    { tierCode: "member", displayName: "Member", minimumSpend: 0, earnRatePercent: 1, sortOrder: 1, isActive: true },
    { tierCode: "silver", displayName: "Silver", minimumSpend: 1_000_000, earnRatePercent: 2, sortOrder: 2, isActive: true },
    { tierCode: "gold", displayName: "Gold", minimumSpend: 5_000_000, earnRatePercent: 3, sortOrder: 3, isActive: true },
    { tierCode: "diamond", displayName: "Diamond", minimumSpend: 10_000_000, earnRatePercent: 5, sortOrder: 4, isActive: true }
  ]
};

function fixture({ account = {}, order = null, pending = null, refundTotal = 0, reversed = {}, notificationService = null } = {}) {
  const state = {
    account: { user_id: 17, tier_code: "member", lifetime_spend: 0, available_points: 0, pending_points: 0, points_debt: 0, ...account },
    order: order && { id: 44, customer_id: 17, status: "completed", payment_status: "paid", loyalty_points_redeemed: 0, loyalty_points_earned: 0, loyalty_eligible_amount: 0, ...order },
    pending: pending && { id: 81, user_id: 17, status: "pending", points_delta: 0, eligible_spend_delta: 0, policy_snapshot: { pointExpiryDays: 365 }, ...pending },
    ledgers: new Map(), calls: [], queries: [], accountUserIds: [], refundTotal, reversed
  };
  const repository = {
    getAccount: async (userId) => { state.accountUserIds.push(Number(userId)); return { ...state.account }; },
    getPolicy: async () => policy,
    calculateLifetimeSpend: async () => Number(state.account.lifetime_spend || 0),
    getLedger: async () => ({ items: [], total: 0 }),
    listTierVouchers: async () => [],
    expiredLots: async () => [],
    updateAccount: async (userId, changes) => { state.accountUserIds.push(Number(userId)); Object.assign(state.account, changes); state.calls.push(["updateAccount", { ...changes }]); },
    consumeLots: async (_userId, points) => { state.calls.push(["consumeLots", points]); },
    insertLedger: async (entry) => {
      if (state.ledgers.has(entry.idempotencyKey)) return false;
      state.ledgers.set(entry.idempotencyKey, entry);
      state.calls.push(["insertLedger", entry]);
      return true;
    },
    linkRedemptionToOrder: async (key, orderId) => state.calls.push(["linkRedemptionToOrder", key, orderId]),
    findOrder: async () => state.order && { ...state.order },
    pendingAward: async () => state.pending?.status === "pending" ? { ...state.pending } : null,
    postPendingAward: async (id, expiry, remaining) => {
      state.pending.status = "posted";
      state.pending.expiresAt = expiry;
      state.pending.remainingPoints = remaining;
      state.calls.push(["postPendingAward", id]);
      return [{ affectedRows: 1 }];
    },
    voidPendingAward: async (id) => { state.pending.status = "void"; state.calls.push(["voidPendingAward", id]); },
    findLedgerByKey: async (key) => state.ledgers.get(key) || null
  };
  const connection = {
    execute: async (sql) => {
      state.queries.push(sql);
      if (sql.includes("SUM(rr.amount)")) return [[{ total: state.refundTotal }]];
      if (sql.includes("earned_reversed")) return [[{ earned_reversed: 0, redeemed_returned: 0, spend_reversed: 0, ...state.reversed }]];
      return [[]];
    }
  };
  const service = new RewardsService(repository, (callback) => callback(connection), notificationService);
  return { service, state, connection };
}

test("checkout preview calculates the cap, discount, and projected earn from current policy", async () => {
  const { service } = fixture({ account: { available_points: 500 } });
  const preview = await service.previewCheckout(17, 100_000, 50);
  assert.equal(preview.maxRedeemablePoints, 200);
  assert.equal(preview.appliedPoints, 50);
  assert.equal(preview.maxDiscountVnd, 20_000);
  assert.equal(preview.projectedEligibleAmount, 95_000);
  assert.equal(preview.projectedEarnPoints, 9);
});

test("checkout preview returns the shipping benefit from the current member tier", async () => {
  const silverPolicy = { ...policy, tiers: policy.tiers.map((tier) => ({ ...tier, shippingDiscountPercent: tier.tierCode === "silver" ? 25 : 0 })) };
  const { service } = fixture({ account: { tier_code: "silver", available_points: 0 } });
  service.repository.getPolicy = async () => silverPolicy;
  service.repository.calculateLifetimeSpend = async () => 1_000_000;
  const preview = await service.previewCheckout(17, 100_000, 0);
  assert.equal(preview.shippingDiscountPercent, 25);
});

test("customer tier summary derives the Diamond badge from eligible paid spend", async () => {
  const { service } = fixture();
  service.repository.getMembershipTier = async () => ({ tier_code: "diamond", display_name: "Diamond", lifetime_spend: 10_896_000 });
  service.repository.calculateLifetimeSpend = async () => 10_896_000;

  const result = await service.customerTier(17);

  assert.deepEqual(result, { account: {
    tier: "diamond", tierName: "Diamond", lifetimeSpend: 10_896_000,
    nextTier: null, progressPercent: 100
  } });
});

test("customer tier summary shows the next tier, remaining spend, and progress within the current tier", async () => {
  const { service, state } = fixture({ account: { tier_code: "silver", lifetime_spend: 1_400_000 } });
  service.repository.getMembershipTier = async () => ({ tier_code: "member", display_name: "Member", lifetime_spend: 0 });
  service.repository.calculateLifetimeSpend = async () => 1_400_000;

  const result = await service.customerTier(17);

  assert.deepEqual(result.account, {
    tier: "silver", tierName: "Silver", lifetimeSpend: 1_400_000,
    nextTier: { tier: "gold", tierName: "Gold", minimumSpend: 5_000_000, remainingSpend: 3_600_000 },
    progressPercent: 10
  });
  assert.equal(state.account.tier_code, "silver");
  assert.equal(state.account.lifetime_spend, 1_400_000);
});

test("customer wallet refreshes all four tiers from completed paid spend without awarding historical points", async () => {
  for (const [spend, expectedTier] of [[0, "member"], [1_000_000, "silver"], [5_000_000, "gold"], [10_000_000, "diamond"]]) {
    const { service, state } = fixture();
    service.repository.calculateLifetimeSpend = async () => spend;

    const wallet = await service.customerWallet(17, { limit: 1 });

    assert.equal(wallet.account.tier, expectedTier);
    assert.equal(wallet.account.lifetimeSpend, spend);
    assert.equal(state.account.tier_code, expectedTier);
    assert.equal(state.account.lifetime_spend, spend);
    assert.equal(state.calls.some(([name]) => name === "insertLedger"), false);
  }
});

test("admin member detail returns the refreshed tier instead of a stale stored Member value", async () => {
  const { service, state } = fixture();
  service.repository.calculateLifetimeSpend = async () => 5_000_000;
  service.repository.getMember = async () => ({ id: 17, full_name: "Test Customer", email: "customer@example.test", tier_code: "member", lifetime_spend: 0 });

  const detail = await service.adminMemberDetail(17);

  assert.equal(detail.member.tierCode, "gold");
  assert.equal(detail.member.lifetimeSpend, 5_000_000);
  assert.equal(state.account.tier_code, "gold");
});

test("birthday preference stores only a valid month and day and can be removed", async () => {
  const { service, state } = fixture();
  const saved = await service.saveBirthday(17, { month: 2, day: 29 });
  assert.deepEqual(saved, { month: 2, day: 29, consented: true });
  assert.equal(state.account.birthday_month, 2);
  assert.equal(state.account.birthday_day, 29);
  await assert.rejects(service.saveBirthday(17, { month: 4, day: 31 }), { code: "REWARDS_BIRTHDAY_INVALID" });
  assert.deepEqual(await service.saveBirthday(17, { month: null, day: null }), { month: null, day: null, consented: false });
  assert.equal(state.account.birthday_month, null);
  assert.equal(state.account.birthday_day, null);
});

test("birthday voucher is issued once for the opted-in customer during their birthday month", async () => {
  const { service, state, connection } = fixture();
  service.getVietnamCalendarParts = () => ({ year: 2026, month: 12 });
  let issueArgs;
  service.repository.hasBirthdayVoucher = async () => null;
  service.repository.issueBirthdayVoucher = async (args) => { issueArgs = args; return { id: 91, code: args.code, name: "Quà sinh nhật" }; };
  service.notificationService = { notifyCustomer: async () => {} };
  const vouchers = await service.ensureBirthdayVoucher({ user_id: 17, birthday_month: 12, birthday_day: 5 }, { isEnabled: true, birthdayVoucherTemplateId: 4, birthdayVoucherValidDays: 30 }, connection);
  assert.equal(vouchers.length, 1);
  assert.equal(issueArgs.userId, 17);
  assert.equal(issueArgs.year, 2026);
  assert.equal(issueArgs.templateId, 4);
  assert.equal(issueArgs.validDays, 30);
  assert.match(issueArgs.code, /^NLB20261217[A-F0-9]{8}$/);
  assert.equal(state.calls.some(([name]) => name === "insertLedger"), false);
});

test("checkout rejects points beyond the configured per-order redemption cap", async () => {
  const { service } = fixture({ account: { available_points: 500 } });
  await assert.rejects(
    service.reserveCheckout(17, { requestedPoints: 201, eligibleMerchandiseAmount: 100_000, connection: {} }),
    (error) => error.code === "REWARDS_REDEMPTION_EXCEEDS_LIMIT"
  );
});

test("settlement posts pending points once and advances spend tier only for completed paid orders", async () => {
  const notifications = [];
  const { service, state } = fixture({
    order: { status: "completed", payment_status: "paid" },
    pending: { points_delta: 200, eligible_spend_delta: 1_000_000 },
    notificationService: { notifyCustomer: async (...args) => notifications.push(args) }
  });
  await service.syncOrderSettlement(44);
  await service.syncOrderSettlement(44);
  assert.equal(state.account.available_points, 200);
  assert.equal(state.account.pending_points, 0);
  assert.equal(state.account.lifetime_spend, 1_000_000);
  assert.equal(state.account.tier_code, "silver");
  assert.equal(state.calls.filter(([name]) => name === "postPendingAward").length, 1);
  assert.equal(notifications.length, 1);
  assert.match(notifications[0][1].title, /Silver/);

  const unpaid = fixture({ order: { status: "completed", payment_status: "unpaid" }, pending: { points_delta: 100, eligible_spend_delta: 10_000 } });
  await unpaid.service.syncOrderSettlement(44);
  assert.equal(unpaid.state.calls.some(([name]) => name === "postPendingAward"), false);
});

test("Customer cancellation accepts camelCase Order fields and reverses pending and redeemed points exactly once", async () => {
  const { service, state, connection } = fixture({
    account: { available_points: 5, pending_points: 40 },
    order: { customerId: 17, loyaltyPointsRedeemed: 30, status: "cancelled", payment_status: "failed" },
    pending: { points_delta: 40, status: "pending" }
  });

  await service.cancelOrderRewards({ id: 44, customerId: 17, loyaltyPointsRedeemed: 30 }, connection, 17);
  await service.cancelOrderRewards({ id: 44, customerId: 17, loyaltyPointsRedeemed: 30 }, connection, 17);

  assert.equal(state.pending.status, "void");
  assert.equal(state.account.pending_points, 0);
  assert.equal(state.account.available_points, 35);
  assert.equal(state.calls.filter(([name]) => name === "voidPendingAward").length, 1);
  assert.equal(state.ledgers.get("order:44:cancel-refund").pointsDelta, 30);
  assert.equal(state.calls.filter(([name, entry]) => name === "insertLedger" && entry.idempotencyKey === "order:44:cancel-refund").length, 1);
  assert.ok(state.accountUserIds.every((userId) => userId === 17));
});

test("eligible spend still advances tier progress when a small order rounds earned points down to zero", async () => {
  const { service, state } = fixture();
  await service.recordPendingAward({ userId: 17, orderId: 44, points: 0, eligibleAmount: 750, policySnapshot: {} }, {});
  assert.equal(state.ledgers.get("order:44:earn").pointsDelta, 0);
  assert.equal(state.ledgers.get("order:44:earn").eligibleSpendDelta, 750);
});

test("partial refund reverses only proportional eligible spend and uses a narrowed ledger query", async () => {
  const { service, state, connection } = fixture({
    order: { loyalty_points_earned: 100, loyalty_points_redeemed: 20, loyalty_eligible_amount: 100_000 },
    account: { available_points: 100, lifetime_spend: 100_000 },
    refundTotal: 25_000
  });
  await service.applyCompletedRefund({ refundId: 6, orderId: 44, amount: 25_000, actorId: 2, connection });
  assert.equal(state.account.lifetime_spend, 75_000);
  assert.equal(state.account.available_points, 80); // 25 earned points removed, 5 redeemed points returned.
  assert.equal(state.ledgers.get("refund:6:rewards:earned").pointsDelta, -25);
  assert.equal(state.ledgers.get("refund:6:rewards:redeemed").pointsDelta, 5);
  const reversalQuery = state.queries.find((sql) => sql.includes("earned_reversed"));
  assert.match(reversalQuery, /event_type='refund_reversal' AND eligible_spend_delta < 0/);
  await service.applyCompletedRefund({ refundId: 6, orderId: 44, amount: 25_000, actorId: 2, connection });
  assert.equal(state.calls.filter(([name, entry]) => name === "insertLedger" && entry.idempotencyKey === "refund:6:rewards").length, 1);
});
