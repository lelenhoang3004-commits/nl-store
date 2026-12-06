import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";

const CUSTOMER_ELIGIBLE_SPEND_SQL = `SELECT purchases.customer_id,
    COALESCE(SUM(GREATEST(0, purchases.eligible_amount - LEAST(purchases.eligible_amount, COALESCE(refunds.total_refunded, 0)))), 0) AS lifetime_spend
  FROM (
    SELECT o.id AS order_id, o.customer_id,
      CASE
        WHEN o.loyalty_policy_snapshot IS NOT NULL OR COALESCE(o.loyalty_eligible_amount, 0) > 0
          THEN GREATEST(0, COALESCE(o.loyalty_eligible_amount, 0))
        ELSE GREATEST(0, COALESCE(o.subtotal, 0) - COALESCE(o.discount_total, 0))
      END AS eligible_amount
    FROM orders o
    LEFT JOIN (
      SELECT order_id, MAX(status = 'reconciled') AS reconciled, MAX(status = 'collected') AS collected
      FROM shipment_cod_collections GROUP BY order_id
    ) cod ON cod.order_id = o.id
    WHERE o.deleted_at IS NULL AND o.status = 'completed' AND o.payment_status = 'paid'
      AND (LOWER(COALESCE(o.payment_method, '')) <> 'cod'
        OR COALESCE(cod.reconciled, 0) = 1
        OR (COALESCE(cod.reconciled, 0) = 0 AND COALESCE(cod.collected, 0) = 0))
  ) purchases
  LEFT JOIN (
    SELECT r.order_id, SUM(rr.amount) AS total_refunded
    FROM return_requests r JOIN return_refunds rr ON rr.request_id = r.id AND rr.status = 'completed'
    GROUP BY r.order_id
  ) refunds ON refunds.order_id = purchases.order_id
  GROUP BY purchases.customer_id`;

export class RewardsRepository {
  constructor(client = databaseClient) { this.client = client; }
  executor(connection) { return connection || this.client.getPool(); }

  async getPolicy(connection = null) {
    const executor = this.executor(connection);
    const [[settings]] = await executor.execute(`SELECT is_enabled, point_value_vnd, max_redemption_percent, point_expiry_days, birthday_voucher_template_id, birthday_voucher_valid_days, updated_at FROM loyalty_settings WHERE id = 1`);
    const [tiers] = await executor.execute(`SELECT tier_code, display_name, minimum_spend, earn_rate_percent, shipping_discount_percent, perks_json, sort_order, is_active FROM loyalty_tiers ORDER BY sort_order, minimum_spend`);
    return { settings: mapSettings(settings), tiers: tiers.map(mapTier) };
  }

  async ensureAccount(userId, connection) {
    await this.executor(connection).execute(`INSERT IGNORE INTO loyalty_accounts (user_id, tier_code) VALUES (?, 'member')`, [userId]);
  }

  async getAccount(userId, connection = null, forUpdate = false) {
    const executor = this.executor(connection);
    if (connection) await this.ensureAccount(userId, connection);
    const [rows] = await executor.execute(`SELECT user_id, tier_code, lifetime_spend, available_points, pending_points, points_debt, birthday_month, birthday_day FROM loyalty_accounts WHERE user_id = ? ${forUpdate ? "FOR UPDATE" : ""}`, [userId]);
    return rows[0] || null;
  }

  async getMembershipTier(userId, connection) {
    const executor = this.executor(connection);
    await this.ensureAccount(userId, connection);
    const [rows] = await executor.execute(
      `SELECT a.tier_code, a.lifetime_spend, t.display_name
       FROM loyalty_accounts a LEFT JOIN loyalty_tiers t ON t.tier_code = a.tier_code
       WHERE a.user_id = ? LIMIT 1`,
      [userId]
    );
    return rows[0] || null;
  }

  async calculateLifetimeSpend(userId, connection = null) {
    const [rows] = await this.executor(connection).execute(
      `SELECT COALESCE(SUM(GREATEST(0, eligible.eligible_amount - LEAST(eligible.eligible_amount, eligible.refunded_amount))), 0) AS lifetime_spend
       FROM (
         SELECT o.id AS order_id,
           CASE
             WHEN o.loyalty_policy_snapshot IS NOT NULL OR COALESCE(o.loyalty_eligible_amount, 0) > 0
               THEN GREATEST(0, COALESCE(o.loyalty_eligible_amount, 0))
             ELSE GREATEST(0, COALESCE(o.subtotal, 0) - COALESCE(o.discount_total, 0))
           END AS eligible_amount,
           COALESCE((
             SELECT SUM(rr.amount)
             FROM return_requests r JOIN return_refunds rr ON rr.request_id = r.id AND rr.status = 'completed'
             WHERE r.order_id = o.id
           ), 0) AS refunded_amount
         FROM orders o
         WHERE o.customer_id = ? AND o.deleted_at IS NULL AND o.status = 'completed' AND o.payment_status = 'paid'
           AND (LOWER(COALESCE(o.payment_method, '')) <> 'cod'
             OR EXISTS (SELECT 1 FROM shipment_cod_collections cod WHERE cod.order_id = o.id AND cod.status = 'reconciled')
             OR NOT EXISTS (SELECT 1 FROM shipment_cod_collections cod WHERE cod.order_id = o.id AND cod.status = 'collected'))
       ) eligible`,
      [userId]
    );
    return Number(rows[0]?.lifetime_spend || 0);
  }

  async refreshAllAccountMemberships(connection) {
    const executor = this.executor(connection);
    await executor.execute(
      `INSERT IGNORE INTO loyalty_accounts (user_id, tier_code)
       SELECT id, 'member' FROM users WHERE UPPER(role) = 'CUSTOMER' AND deleted_at IS NULL`
    );
    await executor.execute(
      `UPDATE loyalty_accounts a
       LEFT JOIN (${CUSTOMER_ELIGIBLE_SPEND_SQL}) spend ON spend.customer_id = a.user_id
       SET a.lifetime_spend = COALESCE(spend.lifetime_spend, 0),
           a.tier_code = COALESCE((
             SELECT t.tier_code FROM loyalty_tiers t
             WHERE t.is_active = 1 AND t.minimum_spend <= COALESCE(spend.lifetime_spend, 0)
             ORDER BY t.minimum_spend DESC, t.sort_order DESC LIMIT 1
           ), 'member'),
           a.updated_at = CURRENT_TIMESTAMP`
    );
  }

  async findOrder(orderId, connection, forUpdate = false) {
    const [rows] = await this.executor(connection).execute(`SELECT id, customer_id, status, payment_status, grand_total, shipping_fee, paid_amount, loyalty_points_redeemed, loyalty_points_earned, loyalty_discount_amount, loyalty_eligible_amount, loyalty_policy_snapshot FROM orders WHERE id = ? AND deleted_at IS NULL LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`, [orderId]);
    return rows[0] || null;
  }

  async insertLedger(entry, connection) {
    const [result] = await this.executor(connection).execute(`INSERT IGNORE INTO loyalty_points_ledger
      (user_id, order_id, event_type, status, points_delta, remaining_points, eligible_spend_delta, idempotency_key, reason, policy_snapshot, expires_at, actor_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [entry.userId, entry.orderId ?? null, entry.eventType, entry.status || "posted", entry.pointsDelta, entry.remainingPoints || 0, entry.eligibleSpendDelta || 0, entry.idempotencyKey, entry.reason || null, entry.policySnapshot ? JSON.stringify(entry.policySnapshot) : null, entry.expiresAt || null, entry.actorId ?? null]);
    return Number(result.affectedRows || 0) === 1;
  }

  async findLedgerByKey(key, connection) {
    const [rows] = await this.executor(connection).execute(`SELECT id, user_id, order_id, event_type, status, points_delta, remaining_points, eligible_spend_delta FROM loyalty_points_ledger WHERE idempotency_key = ? LIMIT 1`, [key]);
    return rows[0] || null;
  }

  async linkRedemptionToOrder(idempotencyKey, orderId, connection) {
    await this.executor(connection).execute(`UPDATE loyalty_points_ledger SET order_id=? WHERE idempotency_key=? AND order_id IS NULL`, [orderId, idempotencyKey]);
  }

  async pendingAward(orderId, connection, forUpdate = false) {
    const [rows] = await this.executor(connection).execute(`SELECT id, user_id, points_delta, eligible_spend_delta, policy_snapshot FROM loyalty_points_ledger WHERE order_id = ? AND event_type = 'pending_earn' AND status = 'pending' ORDER BY id LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`, [orderId]);
    return rows[0] || null;
  }

  async voidPendingAward(id, connection) {
    return this.executor(connection).execute(`UPDATE loyalty_points_ledger SET status = 'void', remaining_points = 0 WHERE id = ? AND status = 'pending'`, [id]);
  }

  async postPendingAward(id, expiresAt, remainingPoints, connection) {
    return this.executor(connection).execute(`UPDATE loyalty_points_ledger SET event_type = 'earn', status = 'posted', expires_at = ?, remaining_points = ? WHERE id = ? AND status = 'pending'`, [expiresAt, remainingPoints, id]);
  }

  async updateAccount(userId, changes, connection) {
    const fields = [];
    const values = [];
    for (const [key, value] of Object.entries(changes)) {
      fields.push(`${key} = ?`); values.push(value);
    }
    if (!fields.length) return;
    fields.push("updated_at = CURRENT_TIMESTAMP");
    values.push(userId);
    await this.executor(connection).execute(`UPDATE loyalty_accounts SET ${fields.join(", ")} WHERE user_id = ?`, values);
  }

  async expiredLots(userId, connection) {
    const [rows] = await this.executor(connection).execute(`SELECT id, order_id, remaining_points FROM loyalty_points_ledger
      WHERE user_id = ? AND status = 'posted' AND remaining_points > 0 AND expires_at IS NOT NULL AND expires_at <= CURRENT_TIMESTAMP
      ORDER BY expires_at, id FOR UPDATE`, [userId]);
    return rows;
  }

  async expireLot(id, connection) {
    await this.executor(connection).execute(`UPDATE loyalty_points_ledger SET status = 'expired', remaining_points = 0 WHERE id = ? AND status = 'posted'`, [id]);
  }

  async consumeLots(userId, points, connection) {
    const [rows] = await this.executor(connection).execute(`SELECT id, remaining_points FROM loyalty_points_ledger
      WHERE user_id = ? AND status = 'posted' AND remaining_points > 0 AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
      ORDER BY CASE WHEN expires_at IS NULL THEN 1 ELSE 0 END, expires_at, created_at, id FOR UPDATE`, [userId]);
    let remaining = points;
    for (const row of rows) {
      if (!remaining) break;
      const consumed = Math.min(remaining, Number(row.remaining_points));
      await this.executor(connection).execute(`UPDATE loyalty_points_ledger SET remaining_points = remaining_points - ? WHERE id = ?`, [consumed, row.id]);
      remaining -= consumed;
    }
    if (remaining > 0) throw new Error("Rewards point lots are inconsistent with the available balance.");
  }

  async getLedger(userId, { page = 1, limit = 15 } = {}, connection = null) {
    const executor = this.executor(connection);
    // TiDB Serverless rejects prepared-statement placeholders in LIMIT/OFFSET
    // (ER_WRONG_ARGUMENTS). Clamp to integers before embedding them, matching
    // listMembers(), while keeping the customer ID bound as a parameter.
    const safePage = clampInteger(page, 1, 100000, 1);
    const safeLimit = clampInteger(limit, 1, 50, 15);
    const offset = (safePage - 1) * safeLimit;
    const [rows] = await executor.execute(`SELECT id, order_id, event_type, status, points_delta, eligible_spend_delta, reason, expires_at, created_at
      FROM loyalty_points_ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ${safeLimit} OFFSET ${offset}`, [userId]);
    const [[count]] = await executor.execute(`SELECT COUNT(*) AS total FROM loyalty_points_ledger WHERE user_id = ?`, [userId]);
    return { items: rows.map(mapLedger), total: Number(count.total || 0) };
  }

  async listTierVouchers(tierCode, connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT v.id, v.code, v.name, v.description, v.discount_type, v.discount_value, v.max_discount_amount, v.min_order_amount, v.expires_at
      FROM loyalty_tier_vouchers tv JOIN vouchers v ON v.id = tv.voucher_id
      WHERE tv.tier_code = ? AND v.status = 'active' AND v.deleted_at IS NULL
        AND (v.starts_at IS NULL OR v.starts_at <= CURRENT_TIMESTAMP) AND (v.expires_at IS NULL OR v.expires_at > CURRENT_TIMESTAMP)
      ORDER BY v.expires_at IS NULL, v.expires_at, v.id`, [tierCode]);
    return rows.map((row) => ({ id: Number(row.id), code: row.code, name: row.name, description: row.description, discountType: row.discount_type, discountValue: Number(row.discount_value || 0), maxDiscountAmount: row.max_discount_amount == null ? null : Number(row.max_discount_amount), minOrderAmount: Number(row.min_order_amount || 0), expiresAt: row.expires_at }));
  }

  async hasBirthdayVoucher(userId, year, connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT voucher_id FROM loyalty_birthday_vouchers WHERE user_id=? AND benefit_year=? LIMIT 1`, [userId, year]);
    return rows[0] || null;
  }

  async issueBirthdayVoucher({ userId, year, code, templateId, validDays }, connection) {
    const executor = this.executor(connection);
    const [result] = await executor.execute(`INSERT INTO vouchers
      (code, name, description, discount_type, discount_value, max_discount_amount, min_order_amount, quantity, used_quantity, starts_at, expires_at, status, conditions)
      SELECT ?, CONCAT('Quà sinh nhật N&L · ', name), 'Voucher sinh nhật dành riêng cho tài khoản thành viên đã xác thực.', discount_type, discount_value, max_discount_amount, min_order_amount, 1, 0, CURRENT_TIMESTAMP, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY), 'active', JSON_OBJECT('loyaltyBirthdayUserId', ?, 'loyaltyBirthdayYear', ?)
      FROM vouchers WHERE id=? AND status='active' AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)`, [code, validDays, userId, year, templateId]);
    if (!Number(result.affectedRows || 0)) return null;
    await executor.execute(`INSERT INTO loyalty_birthday_vouchers (user_id,benefit_year,voucher_id) VALUES (?,?,?)`, [userId, year, result.insertId]);
    const [rows] = await executor.execute(`SELECT id,code,name,description,discount_type,discount_value,max_discount_amount,min_order_amount,expires_at FROM vouchers WHERE id=? LIMIT 1`, [result.insertId]);
    const voucher = rows[0];
    return voucher ? mapVoucher(voucher) : null;
  }

  async listBirthdayVouchers(userId, connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT v.id,v.code,v.name,v.description,v.discount_type,v.discount_value,v.max_discount_amount,v.min_order_amount,v.expires_at
      FROM loyalty_birthday_vouchers b JOIN vouchers v ON v.id=b.voucher_id
      WHERE b.user_id=? AND v.status='active' AND v.deleted_at IS NULL AND (v.expires_at IS NULL OR v.expires_at>CURRENT_TIMESTAMP)
      ORDER BY b.benefit_year DESC`, [userId]);
    return rows.map(mapVoucher);
  }

  async dashboard(connection = null) {
    const executor = this.executor(connection);
    const [[members]] = await executor.execute(`SELECT COUNT(*) AS total FROM users WHERE UPPER(role) = 'CUSTOMER' AND deleted_at IS NULL`);
    const [tierRows] = await executor.execute(`SELECT t.tier_code, t.display_name,
        SUM(CASE WHEN COALESCE(a.tier_code,'member')=t.tier_code THEN 1 ELSE 0 END) AS member_count
      FROM loyalty_tiers t
      LEFT JOIN users u ON UPPER(u.role) = 'CUSTOMER' AND u.deleted_at IS NULL
      LEFT JOIN loyalty_accounts a ON a.user_id = u.id
      GROUP BY t.tier_code, t.display_name, t.sort_order ORDER BY t.sort_order`);
    const [[ledger]] = await executor.execute(`SELECT
      COALESCE(SUM(CASE WHEN event_type IN ('pending_earn','earn','admin_adjustment','refund_reversal','cancellation_refund') AND points_delta > 0 AND status IN ('pending','posted') THEN points_delta ELSE 0 END),0) AS issued,
      COALESCE(-SUM(CASE WHEN event_type IN ('redeem','expiry','refund_reversal','admin_adjustment') AND points_delta < 0 AND status IN ('posted','expired') THEN points_delta ELSE 0 END),0) AS used_or_removed,
      COALESCE(-SUM(CASE WHEN event_type = 'redeem' AND status = 'posted' THEN points_delta ELSE 0 END),0) AS redeemed
      FROM loyalty_points_ledger`);
    const [[account]] = await executor.execute(`SELECT COALESCE(SUM(available_points),0) AS available, COALESCE(SUM(pending_points),0) AS pending FROM loyalty_accounts`);
    const [[benefits]] = await executor.execute(`SELECT COALESCE(SUM(GREATEST(0,
        o.loyalty_discount_amount * (1 - LEAST(1, COALESCE(refunded.total_refunded, 0) / NULLIF(o.loyalty_eligible_amount, 0)))
      )),0) AS points_discount_value
      FROM orders o
      LEFT JOIN (
        SELECT r.order_id, SUM(rr.amount) AS total_refunded
        FROM return_requests r JOIN return_refunds rr ON rr.request_id=r.id AND rr.status='completed'
        GROUP BY r.order_id
      ) refunded ON refunded.order_id=o.id
      WHERE o.loyalty_points_redeemed > 0 AND o.status NOT IN ('cancelled','refunded') AND o.deleted_at IS NULL`);
    return { totalMembers: Number(members.total || 0), tiers: tierRows.map((row) => ({ tierCode: row.tier_code, displayName: row.display_name, memberCount: Number(row.member_count || 0) })), pointsIssued: Number(ledger.issued || 0), pointsRedeemed: Number(ledger.redeemed || 0), pointsRemoved: Number(ledger.used_or_removed || 0), loyaltyDiscountValueVnd: Number(benefits.points_discount_value || 0), availablePoints: Number(account.available || 0), pendingPoints: Number(account.pending || 0) };
  }

  async listMembers({ page = 1, limit = 20, search = "", tier = "all" } = {}, connection = null) {
    const executor = this.executor(connection);
    // TiDB Serverless rejects bound parameters in LIMIT/OFFSET prepared statements.
    // Clamp both values to integers before embedding them in SQL.
    const safePage = clampInteger(page, 1, 100000, 1);
    const safeLimit = clampInteger(limit, 1, 100, 20);
    const offset = (safePage - 1) * safeLimit;
    const clauses = ["UPPER(u.role) = 'CUSTOMER'", "u.deleted_at IS NULL"];
    const params = [];
    if (search) { clauses.push("(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR CAST(u.id AS CHAR) LIKE ?)"); const like = `%${search}%`; params.push(like, like, like, like); }
    if (tier !== "all") { clauses.push("COALESCE(a.tier_code, 'member') = ?"); params.push(tier); }
    const where = clauses.join(" AND ");
    const [rows] = await executor.execute(`SELECT u.id, u.full_name, u.email, u.phone, COALESCE(a.tier_code,'member') AS tier_code, COALESCE(a.lifetime_spend,0) AS lifetime_spend, COALESCE(a.available_points,0) AS available_points, COALESCE(a.pending_points,0) AS pending_points FROM users u LEFT JOIN loyalty_accounts a ON a.user_id = u.id WHERE ${where} ORDER BY COALESCE(a.lifetime_spend,0) DESC, u.id DESC LIMIT ${safeLimit} OFFSET ${offset}`, params);
    const [[count]] = await executor.execute(`SELECT COUNT(*) AS total FROM users u LEFT JOIN loyalty_accounts a ON a.user_id = u.id WHERE ${where}`, params);
    return { items: rows.map((row) => ({ userId: Number(row.id), name: row.full_name, email: row.email, phone: row.phone, tierCode: row.tier_code, lifetimeSpend: Number(row.lifetime_spend), availablePoints: Number(row.available_points), pendingPoints: Number(row.pending_points) })), total: Number(count.total || 0) };
  }

  async getTierVouchers(connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT tv.tier_code, v.id AS voucher_id, v.code, v.name, v.status FROM loyalty_tier_vouchers tv JOIN vouchers v ON v.id = tv.voucher_id ORDER BY tv.tier_code, v.code`);
    return rows.map((row) => ({ tierCode: row.tier_code, voucherId: Number(row.voucher_id), code: row.code, name: row.name, status: row.status }));
  }

  async listActiveVouchers(connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT v.id, v.code, v.name, v.description FROM vouchers v
      LEFT JOIN loyalty_birthday_vouchers b ON b.voucher_id=v.id
      WHERE v.status='active' AND v.deleted_at IS NULL AND b.voucher_id IS NULL
        AND (v.starts_at IS NULL OR v.starts_at <= CURRENT_TIMESTAMP) AND (v.expires_at IS NULL OR v.expires_at > CURRENT_TIMESTAMP)
      ORDER BY v.code LIMIT 250`);
    return rows.map((row) => ({ id: Number(row.id), code: row.code, name: row.name, description: row.description }));
  }

  async isActiveVoucher(id, connection = null) {
    const [rows] = await this.executor(connection).execute(`SELECT id FROM vouchers WHERE id=? AND status='active' AND deleted_at IS NULL AND (starts_at IS NULL OR starts_at<=CURRENT_TIMESTAMP) AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1`, [id]);
    return Boolean(rows[0]);
  }

  async listAccountsForTierRefresh(connection) {
    const [rows] = await this.executor(connection).execute(`SELECT user_id, lifetime_spend FROM loyalty_accounts FOR UPDATE`);
    return rows;
  }

  async updateTier(tierCode, tier, connection) {
    await this.executor(connection).execute(`UPDATE loyalty_tiers SET display_name=?, minimum_spend=?, earn_rate_percent=?, shipping_discount_percent=?, perks_json=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE tier_code=?`, [tier.displayName, tier.minimumSpend, tier.earnRatePercent, tier.shippingDiscountPercent, JSON.stringify(tier.perks), tier.isActive ? 1 : 0, tierCode]);
  }

  async replaceTierVouchers(tierCode, voucherIds, actorId, connection) {
    const executor = this.executor(connection);
    await executor.execute(`DELETE FROM loyalty_tier_vouchers WHERE tier_code=?`, [tierCode]);
    for (const voucherId of voucherIds) {
      const [result] = await executor.execute(`INSERT IGNORE INTO loyalty_tier_vouchers (tier_code,voucher_id,created_by) SELECT ?,id,? FROM vouchers WHERE id=? AND deleted_at IS NULL`, [tierCode, actorId, voucherId]);
      if (!Number(result.affectedRows || 0)) throw new AppError(`Không tìm thấy voucher #${voucherId}.`, 422, "REWARDS_VOUCHER_NOT_FOUND");
    }
  }

  async updateSettings(settings, actorId, connection) {
    await this.executor(connection).execute(`UPDATE loyalty_settings SET is_enabled=?, point_value_vnd=?, max_redemption_percent=?, point_expiry_days=?, birthday_voucher_template_id=?, birthday_voucher_valid_days=?, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=1`, [settings.isEnabled ? 1 : 0, settings.pointValueVnd, settings.maxRedemptionPercent, settings.pointExpiryDays, settings.birthdayVoucherTemplateId, settings.birthdayVoucherValidDays, actorId]);
  }

  async getMember(userId, connection = null) {
    const executor = this.executor(connection);
    const [rows] = await executor.execute(`SELECT u.id, u.full_name, u.email, u.phone, COALESCE(a.tier_code,'member') AS tier_code, COALESCE(a.lifetime_spend,0) AS lifetime_spend, COALESCE(a.available_points,0) AS available_points, COALESCE(a.pending_points,0) AS pending_points, COALESCE(a.points_debt,0) AS points_debt FROM users u LEFT JOIN loyalty_accounts a ON a.user_id = u.id WHERE u.id=? AND UPPER(u.role)='CUSTOMER' AND u.deleted_at IS NULL`, [userId]);
    return rows[0] || null;
  }
}

function mapSettings(row = {}) { return { isEnabled: Boolean(row.is_enabled), pointValueVnd: Number(row.point_value_vnd || 100), maxRedemptionPercent: Number(row.max_redemption_percent || 20), pointExpiryDays: Number(row.point_expiry_days || 365), birthdayVoucherTemplateId: row.birthday_voucher_template_id == null ? null : Number(row.birthday_voucher_template_id), birthdayVoucherValidDays: Number(row.birthday_voucher_valid_days || 30), updatedAt: row.updated_at || null }; }
function mapTier(row = {}) { let perks = row.perks_json; try { if (typeof perks === "string") perks = JSON.parse(perks); } catch { perks = []; } return { tierCode: row.tier_code, displayName: row.display_name, minimumSpend: Number(row.minimum_spend || 0), earnRatePercent: Number(row.earn_rate_percent || 0), shippingDiscountPercent: Number(row.shipping_discount_percent || 0), perks: Array.isArray(perks) ? perks : [], sortOrder: Number(row.sort_order || 0), isActive: Boolean(row.is_active) }; }
function mapVoucher(row = {}) { return { id: Number(row.id), code: row.code, name: row.name, description: row.description, discountType: row.discount_type, discountValue: Number(row.discount_value || 0), maxDiscountAmount: row.max_discount_amount == null ? null : Number(row.max_discount_amount), minOrderAmount: Number(row.min_order_amount || 0), expiresAt: row.expires_at || null }; }
function mapLedger(row = {}) { return { id: Number(row.id), orderId: row.order_id == null ? null : Number(row.order_id), eventType: row.event_type, status: row.status, pointsDelta: Number(row.points_delta || 0), eligibleSpendDelta: Number(row.eligible_spend_delta || 0), reason: row.reason, expiresAt: row.expires_at, createdAt: row.created_at }; }

function clampInteger(value, minimum, maximum, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)));
}
