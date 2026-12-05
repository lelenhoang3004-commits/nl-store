-- N&L Rewards: additive loyalty policy, account balances, and append-only points ledger.
-- No historical orders receive reward points. Existing completed and paid order spend may be
-- summarized from verified order/refund records to initialize membership tier only.
-- Review and apply only after owner approval and a verified restorable production backup.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS loyalty_points_redeemed BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_points_earned BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_eligible_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_policy_snapshot JSON NULL;

CREATE TABLE IF NOT EXISTS loyalty_tiers (
  tier_code VARCHAR(24) NOT NULL,
  display_name VARCHAR(40) NOT NULL,
  minimum_spend DECIMAL(14,2) UNSIGNED NOT NULL DEFAULT 0,
  earn_rate_percent DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 1,
  shipping_discount_percent DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 0,
  perks_json JSON NULL,
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tier_code),
  UNIQUE KEY uq_loyalty_tier_order (sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS loyalty_settings (
  id TINYINT UNSIGNED NOT NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1,
  point_value_vnd DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 100,
  max_redemption_percent DECIMAL(5,2) UNSIGNED NOT NULL DEFAULT 20,
  point_expiry_days SMALLINT UNSIGNED NOT NULL DEFAULT 365,
  birthday_voucher_template_id BIGINT UNSIGNED NULL,
  birthday_voucher_valid_days SMALLINT UNSIGNED NOT NULL DEFAULT 30,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_loyalty_settings_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_loyalty_birthday_voucher_template FOREIGN KEY (birthday_voucher_template_id) REFERENCES vouchers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS loyalty_accounts (
  user_id BIGINT UNSIGNED NOT NULL,
  tier_code VARCHAR(24) NOT NULL DEFAULT 'member',
  lifetime_spend DECIMAL(14,2) UNSIGNED NOT NULL DEFAULT 0,
  available_points BIGINT UNSIGNED NOT NULL DEFAULT 0,
  pending_points BIGINT UNSIGNED NOT NULL DEFAULT 0,
  points_debt BIGINT UNSIGNED NOT NULL DEFAULT 0,
  birthday_month TINYINT UNSIGNED NULL,
  birthday_day TINYINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  KEY idx_loyalty_account_tier_spend (tier_code, lifetime_spend),
  CONSTRAINT fk_loyalty_account_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS loyalty_birthday_vouchers (
  user_id BIGINT UNSIGNED NOT NULL,
  benefit_year SMALLINT UNSIGNED NOT NULL,
  voucher_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, benefit_year),
  UNIQUE KEY uq_loyalty_birthday_voucher (voucher_id),
  CONSTRAINT fk_loyalty_birthday_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_birthday_voucher FOREIGN KEY (voucher_id) REFERENCES vouchers(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS loyalty_points_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NULL,
  event_type ENUM('pending_earn','earn','redeem','cancellation_refund','refund_reversal','admin_adjustment','expiry') NOT NULL,
  status ENUM('pending','posted','void','expired') NOT NULL DEFAULT 'posted',
  points_delta BIGINT NOT NULL,
  remaining_points BIGINT UNSIGNED NOT NULL DEFAULT 0,
  eligible_spend_delta DECIMAL(14,2) NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(140) NOT NULL,
  reason VARCHAR(500) NULL,
  policy_snapshot JSON NULL,
  expires_at DATETIME NULL,
  actor_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_loyalty_ledger_idempotency (idempotency_key),
  KEY idx_loyalty_ledger_user_created (user_id, created_at, id),
  KEY idx_loyalty_ledger_user_expiry (user_id, status, expires_at),
  KEY idx_loyalty_ledger_order (order_id, event_type, status),
  CONSTRAINT fk_loyalty_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_ledger_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loyalty_ledger_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS loyalty_tier_vouchers (
  tier_code VARCHAR(24) NOT NULL,
  voucher_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tier_code, voucher_id),
  KEY idx_loyalty_tier_vouchers_voucher (voucher_id),
  CONSTRAINT fk_loyalty_tier_vouchers_tier FOREIGN KEY (tier_code) REFERENCES loyalty_tiers(tier_code) ON DELETE CASCADE,
  CONSTRAINT fk_loyalty_tier_vouchers_voucher FOREIGN KEY (voucher_id) REFERENCES vouchers(id) ON DELETE CASCADE,
  CONSTRAINT fk_loyalty_tier_vouchers_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO loyalty_tiers (tier_code, display_name, minimum_spend, earn_rate_percent, perks_json, sort_order) VALUES
  ('member', 'Member', 0, 1, JSON_ARRAY('Tích điểm 1% trên giá trị hàng hóa hợp lệ'), 1),
  ('silver', 'Silver', 1000000, 2, JSON_ARRAY('Tích điểm 2%', 'Ưu đãi voucher riêng theo hạng'), 2),
  ('gold', 'Gold', 5000000, 3, JSON_ARRAY('Tích điểm 3%', 'Voucher thành viên Gold'), 3),
  ('diamond', 'Diamond', 10000000, 5, JSON_ARRAY('Tích điểm 5%', 'Đặc quyền và voucher Diamond'), 4);

INSERT IGNORE INTO loyalty_settings (id, is_enabled, point_value_vnd, max_redemption_percent, point_expiry_days) VALUES (1, 1, 100, 20, 365);

-- Initialize membership spend/tier from real completed, paid orders only. No point balance or
-- ledger entries are created for historical orders. INSERT IGNORE preserves any account already
-- initialized by an earlier partial run.
INSERT IGNORE INTO loyalty_accounts (user_id, tier_code, lifetime_spend)
SELECT u.id,
  COALESCE((
    SELECT t.tier_code FROM loyalty_tiers t
    WHERE t.is_active = 1 AND t.minimum_spend <= COALESCE(spend.total_eligible, 0)
    ORDER BY t.minimum_spend DESC LIMIT 1
  ), 'member'),
  COALESCE(spend.total_eligible, 0)
FROM users u
LEFT JOIN (
  SELECT o.customer_id,
    SUM(GREATEST(0,
      (CASE WHEN o.loyalty_policy_snapshot IS NOT NULL
        THEN o.loyalty_eligible_amount
        ELSE GREATEST(0, COALESCE(o.subtotal, 0) - COALESCE(o.discount_total, 0))
      END) - COALESCE(refunded.total_refunded, 0)
    )) AS total_eligible
  FROM orders o
  LEFT JOIN (
    SELECT r.order_id, SUM(rr.amount) AS total_refunded
    FROM return_requests r
    JOIN return_refunds rr ON rr.request_id = r.id AND rr.status = 'completed'
    GROUP BY r.order_id
  ) refunded ON refunded.order_id = o.id
  WHERE o.status = 'completed' AND o.payment_status = 'paid' AND o.deleted_at IS NULL
  GROUP BY o.customer_id
) spend ON spend.customer_id = u.id
WHERE UPPER(u.role) = 'CUSTOMER' AND u.deleted_at IS NULL;
