-- Additive migration. Review and apply only to the dedicated QA database first.
-- This file is not run automatically by application startup or deployment.
CREATE TABLE IF NOT EXISTS `checkout_idempotency` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `actor_scope` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `idempotency_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `order_id` bigint(20) unsigned DEFAULT NULL,
  `payment_transaction_id` bigint(20) unsigned DEFAULT NULL,
  `response_json` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_checkout_idempotency_actor_key` (`actor_scope`, `idempotency_key`),
  KEY `idx_checkout_idempotency_order_id` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
