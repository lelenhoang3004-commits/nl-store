import { RewardsRepository } from "../repositories/rewards.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { withTransaction } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { randomUUID } from "node:crypto";
import { NotificationService } from "./notification.service.js";

const MAX_LEDGER_PAGE = 50;
const MAX_BULK_ISSUE_RECIPIENTS = 100;
const TIER_CODES = new Set(["member", "silver", "gold", "diamond"]);

export class RewardsService {
  constructor(repository = new RewardsRepository(), transactionRunner = withTransaction, notificationService = null) {
    this.repository = repository;
    this.transactionRunner = transactionRunner;
    this.auditRepository = repository instanceof RewardsRepository ? auditLogRepository : null;
    this.notificationService = notificationService || (repository instanceof RewardsRepository ? new NotificationService() : null);
  }

  async customerTier(userId) {
    return this.transactionRunner(async (connection) => {
      const membership = await this.repository.getMembershipTier(userId, connection);
      const policy = await this.repository.getPolicy(connection);
      const lifetimeSpend = Math.max(0, Math.floor(Number(await this.repository.calculateLifetimeSpend(userId, connection) ?? membership?.lifetime_spend ?? 0)));
      const currentTier = resolveTier(policy.tiers || [], lifetimeSpend);
      const tierCode = currentTier?.tierCode || "member";
      if (membership && (Number(membership.lifetime_spend || 0) !== lifetimeSpend || membership.tier_code !== tierCode)) {
        await this.repository.updateAccount(userId, { lifetime_spend: lifetimeSpend, tier_code: tierCode }, connection);
      }
      const nextTier = [...(policy.tiers || [])]
        .filter((tier) => tier.isActive && tier.minimumSpend > lifetimeSpend)
        .sort((left, right) => left.minimumSpend - right.minimumSpend)[0] || null;
      const currentMinimumSpend = Number(currentTier?.minimumSpend || 0);
      const progressPercent = nextTier
        ? Math.max(0, Math.min(100, Math.round((lifetimeSpend - currentMinimumSpend) / (nextTier.minimumSpend - currentMinimumSpend) * 100)))
        : 100;
      return {
        account: {
          tier: tierCode,
          tierName: currentTier?.displayName || membership?.display_name || "Member",
          lifetimeSpend,
          nextTier: nextTier ? {
            tier: nextTier.tierCode,
            tierName: nextTier.displayName,
            minimumSpend: nextTier.minimumSpend,
            remainingSpend: Math.max(0, nextTier.minimumSpend - lifetimeSpend)
          } : null,
          progressPercent
        }
      };
    });
  }

  async customerWallet(userId, query = {}) {
    const page = positiveInt(query.page, 1, 100000, 1);
    const limit = positiveInt(query.limit, 1, MAX_LEDGER_PAGE, 15);
    return this.transactionRunner(async (connection) => {
      let account = await this.repository.getAccount(userId, connection, true);
      const policy = await this.repository.getPolicy(connection);
      await this.expirePoints(account, connection);
      account = await this.repository.getAccount(userId, connection, true);
      const refreshed = await this.refreshMembership(account, policy, connection);
      const tier = policy.tiers.find((item) => item.tierCode === refreshed.tier_code) || policy.tiers[0];
      const nextTier = policy.tiers.find((item) => item.isActive && item.minimumSpend > Number(refreshed.lifetime_spend)) || null;
      const [expiringRows] = await connection.execute(`SELECT COALESCE(SUM(remaining_points),0) AS points, MIN(expires_at) AS next_expiry
        FROM loyalty_points_ledger WHERE user_id=? AND status='posted' AND remaining_points>0 AND expires_at > CURRENT_TIMESTAMP AND expires_at <= DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 DAY)`, [userId]);
      const ledger = await this.repository.getLedger(userId, { page, limit }, connection);
      const birthdayVouchers = await this.ensureBirthdayVoucher(refreshed, policy.settings, connection);
      return {
        account: {
          tier: tier?.tierCode || "member", tierName: tier?.displayName || "Member",
          lifetimeSpend: Number(refreshed.lifetime_spend || 0), availablePoints: Number(refreshed.available_points || 0),
          pendingPoints: Number(refreshed.pending_points || 0), pointsDebt: Number(refreshed.points_debt || 0),
          pointsExpiringSoon: Number(expiringRows[0]?.points || 0), nextExpiryAt: expiringRows[0]?.next_expiry || null,
          birthdayMonth: refreshed.birthday_month == null ? null : Number(refreshed.birthday_month),
          birthdayDay: refreshed.birthday_day == null ? null : Number(refreshed.birthday_day),
          nextTier: nextTier ? { tier: nextTier.tierCode, name: nextTier.displayName, minimumSpend: nextTier.minimumSpend, remainingSpend: Math.max(0, nextTier.minimumSpend - Number(refreshed.lifetime_spend || 0)) } : null,
          progressPercent: nextTier ? Math.min(100, Math.round(Number(refreshed.lifetime_spend || 0) / nextTier.minimumSpend * 100)) : 100
        },
        policy,
        vouchers: [...await this.repository.listTierVouchers(tier?.tierCode || "member", connection), ...birthdayVouchers],
        ledger: { ...ledger, pagination: { page, limit, total: ledger.total, pages: Math.ceil(ledger.total / limit) } }
      };
    });
  }

  async previewCheckout(userId, eligibleMerchandiseAmount, requestedPointsValue = 0) {
    const amount = safeMoney(eligibleMerchandiseAmount);
    return this.transactionRunner(async (connection) => {
      const account = await this.repository.getAccount(userId, connection, true);
      await this.expirePoints(account, connection);
      const policy = await this.repository.getPolicy(connection);
      const current = await this.refreshMembership(await this.repository.getAccount(userId, connection, true), policy, connection);
      const settings = policy.settings;
      const maxDiscount = settings.isEnabled ? Math.floor(amount * settings.maxRedemptionPercent / 100) : 0;
      const maxPoints = Math.min(Number(current.available_points || 0), Math.floor(maxDiscount / settings.pointValueVnd));
      const tier = policy.tiers.find((item) => item.tierCode === current.tier_code) || policy.tiers[0];
      const requestedPoints = positiveInt(requestedPointsValue, 0, Number.MAX_SAFE_INTEGER, 0);
      const appliedPoints = Math.min(requestedPoints, maxPoints);
      const projectedEligibleAmount = Math.max(0, amount - appliedPoints * settings.pointValueVnd);
      const projectedEarnPoints = settings.isEnabled
        ? Math.floor(projectedEligibleAmount * Number(tier?.earnRatePercent || 0) / 100 / settings.pointValueVnd)
        : 0;
      return {
        availablePoints: Number(current.available_points || 0), maxRedeemablePoints: maxPoints,
        maxDiscountVnd: maxPoints * settings.pointValueVnd, pointValueVnd: settings.pointValueVnd,
        maxRedemptionPercent: settings.maxRedemptionPercent, isEnabled: settings.isEnabled,
        tierCode: tier?.tierCode || "member", earnRatePercent: Number(tier?.earnRatePercent || 0),
        shippingDiscountPercent: settings.isEnabled ? Number(tier?.shippingDiscountPercent || 0) : 0,
        projectedEarnPoints, appliedPoints, projectedEligibleAmount
      };
    });
  }

  async assertTierVoucherAllowed(userId, voucherId, connection) {
    if (!voucherId) return;
    const [rows] = await connection.execute(`SELECT tier_code FROM loyalty_tier_vouchers WHERE voucher_id=?`, [voucherId]);
    if (!rows.length) return;
    const account = await this.repository.getAccount(userId, connection, true);
    if (!rows.some((row) => row.tier_code === account.tier_code)) {
      throw new AppError("Voucher này chỉ dành cho hạng thành viên được chỉ định.", 403, "REWARDS_TIER_VOUCHER_FORBIDDEN");
    }
  }

  async reserveCheckout(userId, { requestedPoints = 0, eligibleMerchandiseAmount = 0, connection }) {
    const requested = positiveInt(requestedPoints, 0, Number.MAX_SAFE_INTEGER, 0);
    const merchandise = safeMoney(eligibleMerchandiseAmount);
    const account = await this.repository.getAccount(userId, connection, true);
    await this.expirePoints(account, connection);
    const policy = await this.repository.getPolicy(connection);
    const current = await this.refreshMembership(await this.repository.getAccount(userId, connection, true), policy, connection);
    const settings = policy.settings;
    if (!settings.isEnabled && requested > 0) throw new AppError("Chương trình N&L Rewards hiện đang tạm dừng.", 409, "REWARDS_DISABLED");
    const tier = policy.tiers.find((item) => item.tierCode === current.tier_code) || policy.tiers[0];
    const maxDiscount = Math.floor(merchandise * settings.maxRedemptionPercent / 100);
    const maxPoints = Math.min(Number(current.available_points || 0), Math.floor(maxDiscount / settings.pointValueVnd));
    if (requested > Number(current.available_points || 0)) throw new AppError("Số điểm khả dụng không đủ.", 409, "REWARDS_INSUFFICIENT_POINTS", { availablePoints: Number(current.available_points || 0) });
    if (requested > maxPoints) throw new AppError("Số điểm vượt giới hạn áp dụng cho đơn hàng này.", 409, "REWARDS_REDEMPTION_EXCEEDS_LIMIT", { maxRedeemablePoints: maxPoints, maxDiscountVnd: maxPoints * settings.pointValueVnd });
    const discountAmount = requested * settings.pointValueVnd;
    let redemptionLedgerKey = null;
    if (requested) {
      await this.repository.consumeLots(userId, requested, connection);
      await this.repository.updateAccount(userId, { available_points: Number(current.available_points) - requested }, connection);
      redemptionLedgerKey = `checkout:redeem:${userId}:${randomUUID()}`;
      await this.repository.insertLedger({ userId, eventType: "redeem", status: "posted", pointsDelta: -requested, idempotencyKey: redemptionLedgerKey, reason: "Sử dụng điểm tại checkout", policySnapshot: { pointValueVnd: settings.pointValueVnd, maxRedemptionPercent: settings.maxRedemptionPercent } }, connection);
    }
    const eligibleAmount = Math.max(0, merchandise - discountAmount);
    const earnedPoints = settings.isEnabled ? Math.floor(eligibleAmount * Number(tier?.earnRatePercent || 0) / 100 / settings.pointValueVnd) : 0;
    return {
      requestedPoints: requested,
      redemptionLedgerKey,
      discountAmount,
      eligibleAmount,
      earnedPoints,
      shippingDiscountPercent: settings.isEnabled ? Number(tier?.shippingDiscountPercent || 0) : 0,
      policySnapshot: {
        tierCode: tier?.tierCode || "member", tierName: tier?.displayName || "Member",
        earnRatePercent: Number(tier?.earnRatePercent || 0), pointValueVnd: settings.pointValueVnd,
        shippingDiscountPercent: settings.isEnabled ? Number(tier?.shippingDiscountPercent || 0) : 0,
        maxRedemptionPercent: settings.maxRedemptionPercent, pointExpiryDays: settings.pointExpiryDays,
        eligibleAmount, redeemedPoints: requested, redemptionDiscountAmount: discountAmount
      }
    };
  }

  async recordPendingAward({ userId, orderId, points, eligibleAmount, policySnapshot }, connection) {
    if (!Number(points) && !Number(eligibleAmount)) return;
    const inserted = await this.repository.insertLedger({ userId, orderId, eventType: "pending_earn", status: "pending", pointsDelta: points, eligibleSpendDelta: eligibleAmount, idempotencyKey: `order:${orderId}:earn`, reason: "Điểm đang chờ đơn hàng hoàn tất và thanh toán", policySnapshot }, connection);
    if (inserted) {
      const account = await this.repository.getAccount(userId, connection, true);
      await this.repository.updateAccount(userId, { pending_points: Number(account.pending_points || 0) + Number(points) }, connection);
    }
  }

  async attachRedemptionToOrder(redemptionLedgerKey, orderId, connection) {
    if (!redemptionLedgerKey || !orderId) return;
    await this.repository.linkRedemptionToOrder(redemptionLedgerKey, orderId, connection);
  }

  async syncOrderSettlement(orderId, connection, actorId = null) {
    const order = await this.repository.findOrder(orderId, connection, true);
    if (!order) return;
    const normalizedStatus = String(order.status || "").toLowerCase();
    if (normalizedStatus === "cancelled" || normalizedStatus === "refunded") {
      await this.cancelOrderRewards(order, connection, actorId);
      return;
    }
    if (normalizedStatus !== "completed" || String(order.payment_status || "").toLowerCase() !== "paid") return;
    const pending = await this.repository.pendingAward(orderId, connection, true);
    if (!pending) return;
    const userId = Number(pending.user_id);
    const account = await this.repository.getAccount(userId, connection, true);
    const points = Number(pending.points_delta || 0);
    const spend = Number(pending.eligible_spend_delta || 0);
    const debtOffset = Math.min(Number(account.points_debt || 0), points);
    const available = points - debtOffset;
    const snapshot = parseJson(pending.policy_snapshot) || {};
    const expiresAt = new Date(Date.now() + Math.max(1, Number(snapshot.pointExpiryDays || 365)) * 86400000);
    await this.repository.postPendingAward(pending.id, expiresAt, available, connection);
    const lifetimeSpend = Math.max(0, Number(account.lifetime_spend || 0) + spend);
    const policy = await this.repository.getPolicy(connection);
    const tier = resolveTier(policy.tiers, lifetimeSpend);
    const previousTier = policy.tiers.find((item) => item.tierCode === account.tier_code);
    await this.repository.updateAccount(userId, {
      pending_points: Math.max(0, Number(account.pending_points || 0) - points),
      available_points: Number(account.available_points || 0) + available,
      points_debt: Math.max(0, Number(account.points_debt || 0) - debtOffset),
      lifetime_spend: lifetimeSpend,
      tier_code: tier?.tierCode || "member"
    }, connection);
    if (tier && previousTier && tier.sortOrder > previousTier.sortOrder) {
      await this.notificationService?.notifyCustomer(userId, {
        type: "MEMBERSHIP_TIER_UP",
        title: `Chúc mừng bạn đã lên hạng ${tier.displayName}!`,
        message: `Đơn hàng ${orderId} đã giúp bạn mở khóa quyền lợi thành viên ${tier.displayName}.`,
        link: "#rewards",
        relatedId: Number(orderId),
        eventKey: `rewards-tier-up:${orderId}:${tier.tierCode}`
      }, connection);
    }
  }

  async cancelOrderRewards(order, connection, actorId = null) {
    const userId = orderCustomerId(order);
    const orderId = Number(order?.id);
    if (!userId || !orderId) return;
    const pending = await this.repository.pendingAward(orderId, connection, true);
    if (pending) {
      await this.repository.voidPendingAward(pending.id, connection);
      const account = await this.repository.getAccount(userId, connection, true);
      await this.repository.updateAccount(userId, { pending_points: Math.max(0, Number(account.pending_points || 0) - Number(pending.points_delta || 0)) }, connection);
    }
    const points = orderRedeemedPoints(order);
    if (!points) return;
    const key = `order:${orderId}:cancel-refund`;
    if (await this.repository.findLedgerByKey(key, connection)) return;
    const account = await this.repository.getAccount(userId, connection, true);
    await this.creditPoints({ userId, orderId, points, eventType: "cancellation_refund", reason: "Hoàn điểm do đơn hàng bị hủy", key, actorId, account, connection });
  }

  async applyCompletedRefund({ refundId, orderId, amount, actorId, connection }) {
    const order = await this.repository.findOrder(orderId, connection, true);
    if (!order || !orderCustomerId(order)) return;
    const userId = orderCustomerId(order);
    const key = `refund:${refundId}:rewards`;
    if (await this.repository.findLedgerByKey(key, connection)) return;
    const [[refunds]] = await connection.execute(`SELECT COALESCE(SUM(rr.amount),0) AS total FROM return_refunds rr JOIN return_requests r ON r.id=rr.request_id WHERE r.order_id=? AND rr.status='completed'`, [orderId]);
    const refundTotal = Math.max(0, Number(refunds.total || amount || 0));
    const merchandiseCash = Math.max(1, Number(order.loyalty_eligible_amount || 0));
    const ratio = Math.min(1, refundTotal / merchandiseCash);
    const account = await this.repository.getAccount(userId, connection, true);
    const [[reversed]] = await connection.execute(`SELECT COALESCE(SUM(CASE WHEN event_type='refund_reversal' THEN -points_delta ELSE 0 END),0) AS earned_reversed,
      COALESCE(SUM(CASE WHEN event_type='cancellation_refund' THEN points_delta ELSE 0 END),0) AS redeemed_returned,
      COALESCE(-SUM(CASE WHEN event_type='refund_reversal' AND eligible_spend_delta < 0 THEN eligible_spend_delta ELSE 0 END),0) AS spend_reversed FROM loyalty_points_ledger WHERE order_id=? AND status='posted'`, [orderId]);
    const earnedTarget = Math.floor(Number(order.loyalty_points_earned || 0) * ratio);
    const redeemedTarget = Math.floor(orderRedeemedPoints(order) * ratio);
    const spendTarget = Math.floor(Number(order.loyalty_eligible_amount || 0) * ratio);
    const earnedDelta = Math.max(0, earnedTarget - Number(reversed.earned_reversed || 0));
    const redeemedDelta = Math.max(0, redeemedTarget - Number(reversed.redeemed_returned || 0));
    const spendDelta = Math.max(0, spendTarget - Number(reversed.spend_reversed || 0));
    const policy = await this.repository.getPolicy(connection);
    if (earnedDelta) await this.debitPoints({ userId, orderId: Number(order.id), points: earnedDelta, eventType: "refund_reversal", reason: "Thu hồi điểm tích lũy theo số tiền hoàn", key: `${key}:earned`, account, connection });
    if (redeemedDelta) await this.creditPoints({ userId, orderId: Number(order.id), points: redeemedDelta, eventType: "cancellation_refund", reason: "Hoàn lại điểm đã dùng theo số tiền hoàn", key: `${key}:redeemed`, account: await this.repository.getAccount(userId, connection, true), connection });
    if (spendDelta) {
      await this.repository.insertLedger({ userId, orderId: Number(order.id), eventType: "refund_reversal", status: "posted", pointsDelta: 0, eligibleSpendDelta: -spendDelta, idempotencyKey: `${key}:spend`, reason: "Điều chỉnh chi tiêu hợp lệ theo khoản hoàn", actorId }, connection);
      const latest = await this.repository.getAccount(userId, connection, true);
      const lifetimeSpend = Math.max(0, Number(latest.lifetime_spend || 0) - spendDelta);
      const nextTier = resolveTier(policy.tiers, lifetimeSpend);
      await this.repository.updateAccount(userId, { lifetime_spend: lifetimeSpend, tier_code: nextTier?.tierCode || "member" }, connection);
    }
    // A zero-point marker makes repeated refund confirmations idempotent even before later partial refund deltas are calculated.
    await this.repository.insertLedger({ userId, orderId: Number(order.id), eventType: "refund_reversal", status: "posted", pointsDelta: 0, idempotencyKey: key, reason: `Refund ${refundId} rewards reconciliation`, actorId }, connection);
  }

  async adminDashboard() {
    await this.transactionRunner((connection) => this.repository.refreshAllAccountMemberships(connection));
    const [policy, stats, tierVouchers, vouchers] = await Promise.all([this.repository.getPolicy(), this.repository.dashboard(), this.repository.getTierVouchers(), this.repository.listActiveVouchers()]);
    return { ...stats, policy, tierVouchers, vouchers };
  }

  async saveBirthday(userIdValue, payload = {}) {
    const userId = positiveInt(userIdValue, 1, Number.MAX_SAFE_INTEGER, 0);
    const rawMonth = payload.month;
    const rawDay = payload.day;
    const clearing = [null, "", undefined].includes(rawMonth) && [null, "", undefined].includes(rawDay);
    let month = null;
    let day = null;
    if (!clearing) {
      month = positiveInt(rawMonth, 1, 12, 0);
      day = positiveInt(rawDay, 1, 31, 0);
      if (!month || !day || day > new Date(Date.UTC(2000, month, 0)).getUTCDate()) {
        throw new AppError("Tháng và ngày sinh chưa hợp lệ.", 422, "REWARDS_BIRTHDAY_INVALID");
      }
    }
    await this.transactionRunner(async (connection) => {
      const account = await this.repository.getAccount(userId, connection, true);
      if (!account) throw new AppError("Không tìm thấy tài khoản thành viên.", 404, "REWARDS_MEMBER_NOT_FOUND");
      await this.repository.updateAccount(userId, { birthday_month: month, birthday_day: day }, connection);
    });
    return { month, day, consented: !clearing };
  }

  async ensureBirthdayVoucher(account, settings, connection) {
    const month = Number(account?.birthday_month || 0);
    const day = Number(account?.birthday_day || 0);
    const templateId = Number(settings?.birthdayVoucherTemplateId || 0);
    if (!month || !day) return [];
    if (!settings?.isEnabled || !templateId) return this.repository.listBirthdayVouchers(Number(account.user_id), connection);
    const today = this.getVietnamCalendarParts();
    if (month !== Number(today?.month)) return this.repository.listBirthdayVouchers(Number(account.user_id), connection);
    const year = Number(today.year);
    if (await this.repository.hasBirthdayVoucher(Number(account.user_id), year, connection)) {
      return this.repository.listBirthdayVouchers(Number(account.user_id), connection);
    }
    const code = `NLB${year}${String(month).padStart(2, "0")}${Number(account.user_id)}${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`.slice(0, 40);
    const voucher = await this.repository.issueBirthdayVoucher({ userId: Number(account.user_id), year, code, templateId, validDays: positiveInt(settings.birthdayVoucherValidDays, 1, 60, 30) }, connection);
    if (voucher) {
      await this.notificationService?.notifyCustomer(Number(account.user_id), {
        type: "MEMBERSHIP_BIRTHDAY_VOUCHER",
        title: "Quà sinh nhật N&L Rewards đã sẵn sàng",
        message: "Mã ưu đãi sinh nhật đã được thêm vào ví N&L Rewards của bạn.",
        link: "#rewards",
        relatedId: voucher.id,
        eventKey: `rewards-birthday:${account.user_id}:${year}`
      }, connection);
      return [voucher];
    }
    return [];
  }

  getVietnamCalendarParts(now = new Date()) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "numeric" }).formatToParts(now);
    return { year: Number(parts.find((part) => part.type === "year")?.value), month: Number(parts.find((part) => part.type === "month")?.value) };
  }

  async adminListMembers(query = {}) {
    const page = positiveInt(query.page, 1, 100000, 1);
    const limit = positiveInt(query.limit, 1, 100, 20);
    const tier = query.tier && query.tier !== "all" ? normalizeTier(query.tier) : "all";
    await this.transactionRunner((connection) => this.repository.refreshAllAccountMemberships(connection));
    const result = await this.repository.listMembers({ page, limit, tier, search: String(query.search || "").trim().slice(0, 120) });
    return { ...result, pagination: { page, limit, total: result.total, pages: Math.ceil(result.total / limit) } };
  }

  async adminMemberDetail(userId) {
    const member = await this.repository.getMember(positiveInt(userId, 1, Number.MAX_SAFE_INTEGER, 0));
    if (!member) throw new AppError("Không tìm thấy khách hàng.", 404, "REWARDS_MEMBER_NOT_FOUND");
    const wallet = await this.customerWallet(Number(userId), { limit: 25 });
    return { member: { ...mapMember(member), tierCode: wallet.account.tier, lifetimeSpend: wallet.account.lifetimeSpend }, wallet };
  }

  async adminAdjustPoints(userIdValue, payload = {}, actor) {
    const userId = positiveInt(userIdValue, 1, Number.MAX_SAFE_INTEGER, 0);
    const points = Number(payload.points);
    const reason = String(payload.reason || "").trim().slice(0, 500);
    if (!userId || !Number.isSafeInteger(points) || points === 0 || Math.abs(points) > 10000000 || reason.length < 5) throw new AppError("Nhập số điểm điều chỉnh hợp lệ và lý do tối thiểu 5 ký tự.", 422, "REWARDS_ADJUSTMENT_INVALID");
    const requestKey = String(payload.idempotencyKey || "").trim();
    if (requestKey && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)) throw new AppError("Mã yêu cầu phát hành điểm không hợp lệ.", 422, "REWARDS_ISSUANCE_KEY_INVALID");
    await this.transactionRunner(async (connection) => {
      const member = await this.repository.getMember(userId, connection);
      if (!member) throw new AppError("Không tìm thấy khách hàng.", 404, "REWARDS_MEMBER_NOT_FOUND");
      const account = await this.repository.getAccount(userId, connection, true);
      await this.expirePoints(account, connection);
      const key = requestKey ? `admin-adjust:${actor.id}:${requestKey}` : `admin-adjust:${actor.id}:${randomUUID()}`;
      const existing = requestKey ? await this.repository.findLedgerByKey(key, connection) : null;
      if (existing) {
        if (Number(existing.user_id) !== userId || Number(existing.points_delta) !== points || existing.event_type !== "admin_adjustment") {
          throw new AppError("Mã yêu cầu đã được dùng cho một giao dịch khác.", 409, "REWARDS_ISSUANCE_KEY_CONFLICT");
        }
        return;
      }
      if (points > 0) await this.creditPoints({ userId, points, eventType: "admin_adjustment", reason, key, actorId: actor.id, account, connection, neverExpires: true });
      else {
        if (-points > Number(account.available_points || 0)) throw new AppError("Không thể trừ quá số điểm khả dụng.", 409, "REWARDS_ADJUSTMENT_EXCEEDS_BALANCE", { availablePoints: Number(account.available_points || 0) });
        await this.debitPoints({ userId, points: -points, eventType: "admin_adjustment", reason, key, actorId: actor.id, account, connection });
      }
      await this.auditRepository?.recordEvent({ actorId: actor.id, actorRole: actor.role, module: "rewards", action: "rewards.points_adjust", entityType: "user", entityId: userId, entityLabel: member.email, summary: "Admin đã điều chỉnh điểm N&L Rewards.", changes: { points, reason } }, connection);
    });
    return this.adminMemberDetail(userId);
  }

  async adminIssuePoints(userIdValue, payload = {}, actor) {
    const points = Number(payload.points);
    const idempotencyKey = String(payload.idempotencyKey || "").trim();
    if (!Number.isSafeInteger(points) || points < 1 || points > 10000000 || !idempotencyKey) {
      throw new AppError("Nhập số điểm phát hành từ 1 đến 10.000.000 và mã yêu cầu hợp lệ.", 422, "REWARDS_ISSUANCE_INVALID");
    }
    return this.adminAdjustPoints(userIdValue, { ...payload, points, idempotencyKey }, actor);
  }

  async adminIssuePointsBulk(payload = {}, actor) {
    const points = Number(payload.points);
    const reason = String(payload.reason || "").trim().slice(0, 450);
    const requestKey = String(payload.idempotencyKey || "").trim();
    const suppliedIds = Array.isArray(payload.userIds) ? payload.userIds : [];
    const userIds = [...new Set(suppliedIds.map((value) => Number(value)))];
    if (!Number.isSafeInteger(points) || points < 1 || points > 10000000 || reason.length < 5
      || suppliedIds.length < 1 || suppliedIds.length > MAX_BULK_ISSUE_RECIPIENTS
      || userIds.some((userId) => !Number.isSafeInteger(userId) || userId < 1)
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)) {
      throw new AppError(`Nhập danh sách từ 1 đến ${MAX_BULK_ISSUE_RECIPIENTS} khách hàng, số điểm hợp lệ và lý do phát hành.`, 422, "REWARDS_BULK_ISSUANCE_INVALID");
    }
    return this.transactionRunner(async (connection) => {
      let issuedCount = 0;
      let alreadyIssuedCount = 0;
      for (const userId of userIds) {
        const member = await this.repository.getMember(userId, connection);
        if (!member) throw new AppError(`Không tìm thấy khách hàng #${userId}; đợt này chưa ghi nhận điểm nào.`, 404, "REWARDS_MEMBER_NOT_FOUND");
        const account = await this.repository.getAccount(userId, connection, true);
        await this.expirePoints(account, connection);
        const key = `admin-bulk:${actor.id}:${requestKey}:${userId}`;
        const existing = await this.repository.findLedgerByKey(key, connection);
        if (existing) {
          if (Number(existing.user_id) !== userId || Number(existing.points_delta) !== points || existing.event_type !== "admin_adjustment") {
            throw new AppError("Mã đợt phát hành đã được dùng cho giao dịch khác.", 409, "REWARDS_BULK_ISSUANCE_KEY_CONFLICT");
          }
          alreadyIssuedCount += 1;
          continue;
        }
        const inserted = await this.creditPoints({
          userId, points, eventType: "admin_adjustment", reason: `Phát hành hàng loạt: ${reason}`.slice(0, 500),
          key, actorId: actor.id, account, connection, neverExpires: true
        });
        if (!inserted) { alreadyIssuedCount += 1; continue; }
        issuedCount += 1;
        await this.auditRepository?.recordEvent({ actorId: actor.id, actorRole: actor.role, module: "rewards", action: "rewards.points_adjust", entityType: "user", entityId: userId, entityLabel: member.email, summary: "Admin đã phát hành điểm N&L Rewards theo đợt.", changes: { points, reason, requestKey } }, connection);
      }
      return { requestedCount: userIds.length, issuedCount, alreadyIssuedCount, pointsPerCustomer: points, totalPointsIssued: issuedCount * points };
    });
  }

  async adminUpdatePolicy(payload = {}, actor) {
    const settings = normalizeSettings(payload.settings || {});
    const tiersInput = Array.isArray(payload.tiers) ? payload.tiers : [];
    const policy = await this.transactionRunner(async (connection) => {
      const current = await this.repository.getPolicy(connection);
      if (settings.birthdayVoucherTemplateId && !await this.repository.isActiveVoucher(settings.birthdayVoucherTemplateId, connection)) {
        throw new AppError("Voucher sinh nhật phải đang hoạt động.", 422, "REWARDS_BIRTHDAY_VOUCHER_INVALID");
      }
      const tiers = current.tiers.map((tier) => {
        const update = tiersInput.find((item) => String(item.tierCode || "").toLowerCase() === tier.tierCode);
        return update ? normalizeTierInput(tier.tierCode, update, tier) : tier;
      });
      validateTierThresholds(tiers);
      await this.repository.updateSettings(settings, actor.id, connection);
      for (const tier of tiers) await this.repository.updateTier(tier.tierCode, tier, connection);
      await this.repository.refreshAllAccountMemberships(connection);
      await this.auditRepository?.recordEvent({ actorId: actor.id, actorRole: actor.role, module: "rewards", action: "rewards.policy_update", entityType: "policy", entityId: "nl-rewards", summary: "Admin đã cập nhật chính sách thành viên và tích điểm.", changes: { settings, tiers: tiers.map(({ tierCode, minimumSpend, earnRatePercent, shippingDiscountPercent, isActive }) => ({ tierCode, minimumSpend, earnRatePercent, shippingDiscountPercent, isActive })) } }, connection);
      return this.repository.getPolicy(connection);
    });
    return policy;
  }

  async refreshMembership(account, policy, connection) {
    if (!account?.user_id || !this.repository.calculateLifetimeSpend) return account;
    const lifetimeSpend = Math.max(0, Math.floor(Number(await this.repository.calculateLifetimeSpend(account.user_id, connection) || 0)));
    const tier = resolveTier(policy.tiers, lifetimeSpend);
    const tierCode = tier?.tierCode || "member";
    if (Number(account.lifetime_spend || 0) !== lifetimeSpend || account.tier_code !== tierCode) {
      await this.repository.updateAccount(Number(account.user_id), { lifetime_spend: lifetimeSpend, tier_code: tierCode }, connection);
    }
    return { ...account, lifetime_spend: lifetimeSpend, tier_code: tierCode };
  }

  async adminSetTierVouchers(tierValue, payload = {}, actor) {
    const tierCode = normalizeTier(tierValue);
    const ids = [...new Set((Array.isArray(payload.voucherIds) ? payload.voucherIds : []).map((id) => positiveInt(id, 1, Number.MAX_SAFE_INTEGER, 0)).filter(Boolean))];
    return this.transactionRunner(async (connection) => {
      await this.repository.replaceTierVouchers(tierCode, ids, actor.id, connection);
      await this.auditRepository?.recordEvent({ actorId: actor.id, actorRole: actor.role, module: "rewards", action: "rewards.voucher_map", entityType: "loyalty_tier", entityId: tierCode, summary: "Admin đã cập nhật voucher đặc quyền theo hạng.", changes: { voucherIds: ids } }, connection);
      return { tierCode, vouchers: await this.repository.getTierVouchers(connection) };
    });
  }

  async expirePoints(account, connection) {
    const userId = Number(account?.user_id || 0);
    if (!userId) return;
    const lots = await this.repository.expiredLots(userId, connection);
    let expiredTotal = 0;
    for (const lot of lots) {
      const points = Number(lot.remaining_points || 0);
      if (!points) continue;
      await this.repository.expireLot(lot.id, connection);
      await this.repository.insertLedger({ userId, orderId: lot.order_id, eventType: "expiry", status: "expired", pointsDelta: -points, idempotencyKey: `expiry:lot:${lot.id}`, reason: "Điểm thưởng đã hết hạn" }, connection);
      expiredTotal += points;
    }
    if (expiredTotal) {
      const latest = await this.repository.getAccount(userId, connection, true);
      await this.repository.updateAccount(userId, { available_points: Math.max(0, Number(latest.available_points || 0) - expiredTotal) }, connection);
    }
  }

  async creditPoints({ userId, orderId = null, points, eventType, reason, key, actorId = null, account = null, connection, neverExpires = false }) {
    const current = account || await this.repository.getAccount(userId, connection, true);
    const debtOffset = Math.min(Number(current.points_debt || 0), Number(points));
    const remaining = Number(points) - debtOffset;
    const policy = neverExpires ? null : await this.repository.getPolicy(connection);
    const expiryDays = Number(policy?.settings.pointExpiryDays || 365);
    const expiresAt = neverExpires ? null : new Date(Date.now() + Math.max(1, expiryDays) * 86400000);
    const inserted = await this.repository.insertLedger({ userId, orderId, eventType, status: "posted", pointsDelta: points, remainingPoints: remaining, idempotencyKey: key, reason, policySnapshot: neverExpires ? null : { pointExpiryDays: expiryDays }, expiresAt, actorId }, connection);
    if (inserted) await this.repository.updateAccount(userId, { available_points: Number(current.available_points || 0) + remaining, points_debt: Math.max(0, Number(current.points_debt || 0) - debtOffset) }, connection);
    return inserted;
  }

  async debitPoints({ userId, orderId = null, points, eventType, reason, key, actorId = null, account = null, connection }) {
    const current = account || await this.repository.getAccount(userId, connection, true);
    const available = Number(current.available_points || 0);
    const consumed = Math.min(available, Number(points));
    const debt = Number(points) - consumed;
    await this.repository.consumeLots(userId, consumed, connection);
    const inserted = await this.repository.insertLedger({ userId, orderId, eventType, status: "posted", pointsDelta: -Number(points), remainingPoints: 0, idempotencyKey: key, reason, actorId }, connection);
    if (inserted) await this.repository.updateAccount(userId, { available_points: available - consumed, points_debt: Number(current.points_debt || 0) + debt }, connection);
    return inserted;
  }
}

function orderCustomerId(order = {}) { return Number(order.customerId ?? order.customer_id) || 0; }
function orderRedeemedPoints(order = {}) { return Math.max(0, Number(order.loyaltyPointsRedeemed ?? order.loyalty_points_redeemed) || 0); }
function safeMoney(value) { const n = Number(value); return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0; }
function positiveInt(value, min, max, fallback) { const n = Number(value); return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback; }
function resolveTier(tiers, spend) { return [...tiers].filter((tier) => tier.isActive && tier.minimumSpend <= spend).sort((a, b) => b.minimumSpend - a.minimumSpend)[0] || tiers.find((tier) => tier.tierCode === "member"); }
function normalizeTier(value) { const tier = String(value || "").trim().toLowerCase(); if (!TIER_CODES.has(tier)) throw new AppError("Hạng thành viên không hợp lệ.", 422, "REWARDS_TIER_INVALID"); return tier; }
function normalizeSettings(value) { const pointValueVnd = positiveInt(value.pointValueVnd, 1, 1000000, 100); const maxRedemptionPercent = Number(value.maxRedemptionPercent); const pointExpiryDays = positiveInt(value.pointExpiryDays, 1, 3650, 365); const birthdayVoucherTemplateId = value.birthdayVoucherTemplateId == null || value.birthdayVoucherTemplateId === "" ? null : positiveInt(value.birthdayVoucherTemplateId, 1, Number.MAX_SAFE_INTEGER, 0); const birthdayVoucherValidDays = positiveInt(value.birthdayVoucherValidDays, 1, 60, 30); if (!Number.isFinite(maxRedemptionPercent) || maxRedemptionPercent < 1 || maxRedemptionPercent > 100 || (value.birthdayVoucherTemplateId != null && value.birthdayVoucherTemplateId !== "" && !birthdayVoucherTemplateId)) throw new AppError("Chính sách Rewards chưa hợp lệ.", 422, "REWARDS_POLICY_INVALID"); return { isEnabled: value.isEnabled !== false, pointValueVnd, maxRedemptionPercent, pointExpiryDays, birthdayVoucherTemplateId, birthdayVoucherValidDays }; }
function normalizeTierInput(code, value, current) { const minimumSpend = safeMoney(value.minimumSpend); const earnRatePercent = Number(value.earnRatePercent); const shippingDiscountPercent = Number(value.shippingDiscountPercent ?? current.shippingDiscountPercent ?? 0); const displayName = String(value.displayName || current.displayName).trim().slice(0, 40); const perks = Array.isArray(value.perks) ? value.perks.map((item) => String(item).trim().slice(0, 140)).filter(Boolean).slice(0, 12) : current.perks; if (!displayName || !Number.isFinite(earnRatePercent) || earnRatePercent < 0 || earnRatePercent > 100 || !Number.isFinite(shippingDiscountPercent) || shippingDiscountPercent < 0 || shippingDiscountPercent > 100) throw new AppError("Thông tin hạng thành viên chưa hợp lệ.", 422, "REWARDS_TIER_INVALID"); return { ...current, tierCode: code, displayName, minimumSpend, earnRatePercent, shippingDiscountPercent, perks, isActive: code === "member" ? true : value.isActive !== false }; }
function validateTierThresholds(tiers) { const codes = ["member", "silver", "gold", "diamond"]; const ordered = codes.map((code) => tiers.find((tier) => tier.tierCode === code)); if (ordered.some((tier) => !tier) || ordered[0].minimumSpend !== 0 || ordered.slice(1).some((tier, index) => !tier.isActive || tier.minimumSpend <= ordered[index].minimumSpend)) throw new AppError("Ngưỡng hạng phải tăng dần; Member luôn bắt đầu từ 0đ.", 422, "REWARDS_TIER_THRESHOLDS_INVALID"); }
function parseJson(value) { if (!value) return null; if (typeof value === "object") return value; try { return JSON.parse(value); } catch { return null; } }
function mapMember(row = {}) { return { userId: Number(row.id), name: row.full_name, email: row.email, phone: row.phone, tierCode: row.tier_code, lifetimeSpend: Number(row.lifetime_spend || 0), availablePoints: Number(row.available_points || 0), pendingPoints: Number(row.pending_points || 0), pointsDebt: Number(row.points_debt || 0) }; }
