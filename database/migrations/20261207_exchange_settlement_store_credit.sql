-- Add exchange price settlement fields and a monetary customer wallet.
-- Existing orders, payment records, and balances are not backfilled or changed.
-- Apply once after reviewing the target schema and taking a restorable backup.

ALTER TABLE orders
  ADD COLUMN store_credit_applied_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER paid_amount;

ALTER TABLE return_requests
  ADD COLUMN exchange_due_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER customer_request_key,
  ADD COLUMN exchange_surplus_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER exchange_due_amount,
  ADD COLUMN exchange_payment_status VARCHAR(24) NOT NULL DEFAULT 'not_required' AFTER exchange_surplus_amount,
  ADD COLUMN exchange_payment_method VARCHAR(40) NULL AFTER exchange_payment_status,
  ADD COLUMN exchange_payment_reference VARCHAR(120) NULL AFTER exchange_payment_method,
  ADD COLUMN exchange_payment_confirmed_by BIGINT UNSIGNED NULL AFTER exchange_payment_reference,
  ADD COLUMN exchange_payment_confirmed_at DATETIME NULL AFTER exchange_payment_confirmed_by,
  ADD COLUMN exchange_surplus_method VARCHAR(40) NULL AFTER exchange_payment_confirmed_at,
  ADD COLUMN exchange_surplus_details JSON NULL AFTER exchange_surplus_method,
  ADD COLUMN exchange_surplus_status VARCHAR(24) NOT NULL DEFAULT 'not_required' AFTER exchange_surplus_details,
  ADD CONSTRAINT fk_return_exchange_payment_confirmer FOREIGN KEY (exchange_payment_confirmed_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE return_request_items
  ADD COLUMN replacement_unit_price_snapshot DECIMAL(12,2) NULL AFTER replacement_color_snapshot;

CREATE TABLE customer_store_credit_wallets (
  user_id BIGINT UNSIGNED NOT NULL,
  balance DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_customer_store_credit_wallet_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE customer_store_credit_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  amount_delta DECIMAL(12,2) NOT NULL,
  source_type VARCHAR(40) NOT NULL,
  source_id BIGINT UNSIGNED NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  note VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customer_store_credit_idempotency (idempotency_key),
  KEY idx_customer_store_credit_ledger_user (user_id, created_at, id),
  CONSTRAINT fk_customer_store_credit_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_customer_store_credit_ledger_actor FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
