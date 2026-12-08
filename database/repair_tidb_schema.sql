-- N&L Store additive TiDB schema repair
-- Generated from n_l_shop.sql and database/migrations/*.sql.
-- Target must be the existing n_l_shop database. This file contains no DROP, DELETE, TRUNCATE,
-- INSERT, UPDATE, REPLACE, or seed-account statements. It only creates missing tables,
-- adds missing columns/indexes/foreign keys, and preserves existing rows and values.
--
-- Before running against non-empty data, create and verify a TiDB Cloud backup/export.
-- For a confirmed empty database, the project runner verifies zero rows before applying this additive DDL.
-- Run with a SQL client that stops on the first error. Review any duplicate-key/orphan-FK error
-- before continuing; the script deliberately does not delete conflicting data to force a constraint.
-- A missing AUTO_INCREMENT primary-key column on an existing table is reported for manual review
-- rather than synthesized, because adding IDs to an existing populated table needs a deliberate plan.

USE `n_l_shop`;
SELECT DATABASE() AS repair_target_database;

-- 1. Create absent baseline and migration tables in foreign-key dependency order.
-- CREATE TABLE IF NOT EXISTS leaves an existing table and all its rows untouched.

-- users
CREATE TABLE IF NOT EXISTS `users` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `email` varchar(150) DEFAULT NULL,
  `full_name` varchar(150) NOT NULL,
  `phone` varchar(20) DEFAULT NULL,
  `avatar_url` varchar(255) DEFAULT NULL,
  `provider` varchar(30) DEFAULT NULL,
  `provider_id` varchar(191) DEFAULT NULL,
  `phone_verified_at` datetime DEFAULT NULL,
  `email_verified_at` datetime DEFAULT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `auth_version` int unsigned NOT NULL DEFAULT 0,
  `role` enum('ADMIN','STAFF','CUSTOMER','GUEST') DEFAULT 'CUSTOMER',
  `permissions` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`permissions`)),
  `status` enum('active','inactive','locked') DEFAULT 'active',
  `address_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`address_json`)),
  `refresh_token_hash` varchar(255) DEFAULT NULL,
  `refresh_token_expires_at` datetime DEFAULT NULL,
  `last_login_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`),
  UNIQUE KEY `uq_users_provider_identity` (`provider`,`provider_id`),
  UNIQUE KEY `uq_users_phone` (`phone`)
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- carts
CREATE TABLE IF NOT EXISTS `carts` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `status` enum('active','converted','abandoned') DEFAULT 'active',
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_carts_user_status` (`user_id`,`status`),
  CONSTRAINT `fk_carts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- categories
CREATE TABLE IF NOT EXISTS `categories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `slug` varchar(120) NOT NULL,
  `description` varchar(500) DEFAULT NULL,
  `parent_id` bigint(20) unsigned DEFAULT NULL,
  `image_url` varchar(255) DEFAULT NULL,
  `status` enum('active','inactive') DEFAULT 'active',
  `sort_order` int(11) DEFAULT 0,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `slug` (`slug`),
  KEY `fk_categories_parent` (`parent_id`),
  CONSTRAINT `fk_categories_parent` FOREIGN KEY (`parent_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- products
CREATE TABLE IF NOT EXISTS `products` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `slug` varchar(220) NOT NULL,
  `sku` varchar(100) NOT NULL,
  `category_id` bigint(20) unsigned DEFAULT NULL,
  `brand` varchar(100) DEFAULT NULL,
  `short_description` varchar(500) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `sale_price` decimal(12,2) DEFAULT NULL,
  `stock` int(11) NOT NULL DEFAULT 0,
  `sold` int(11) NOT NULL DEFAULT 0,
  `status` enum('active','inactive','out_of_stock') DEFAULT 'active',
  `thumbnail_url` varchar(255) DEFAULT NULL,
  `gallery_urls` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`gallery_urls`)),
  `tags` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`tags`)),
  `product_attributes` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`product_attributes`)),
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `slug` (`slug`),
  UNIQUE KEY `sku` (`sku`),
  KEY `fk_products_category` (`category_id`),
  CONSTRAINT `fk_products_category` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- cart_items
CREATE TABLE IF NOT EXISTS `cart_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `cart_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `variant_id` varchar(100) DEFAULT NULL,
  `variant_key` varchar(255) NOT NULL,
  `size` varchar(50) DEFAULT NULL,
  `color` varchar(80) DEFAULT NULL,
  `product_name` varchar(200) NOT NULL,
  `product_sku` varchar(100) DEFAULT NULL,
  `product_image_url` varchar(255) DEFAULT NULL,
  `unit_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `total_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `is_selected` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cart_items_variant` (`cart_id`,`variant_key`),
  KEY `fk_cart_items_product` (`product_id`),
  CONSTRAINT `fk_cart_items_cart` FOREIGN KEY (`cart_id`) REFERENCES `carts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cart_items_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- newsletter_subscribers
CREATE TABLE IF NOT EXISTS `newsletter_subscribers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `email` varchar(150) NOT NULL,
  `full_name` varchar(150) DEFAULT NULL,
  `source` varchar(50) DEFAULT 'website',
  `status` enum('subscribed','unsubscribed') DEFAULT 'subscribed',
  `unsubscribe_token` varchar(255) DEFAULT NULL,
  `subscribed_at` datetime DEFAULT NULL,
  `unsubscribed_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`)
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- orders
CREATE TABLE IF NOT EXISTS `orders` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `order_code` varchar(50) NOT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `customer_name` varchar(150) NOT NULL,
  `customer_email` varchar(150) DEFAULT NULL,
  `customer_phone` varchar(20) DEFAULT NULL,
  `shipping_address` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`shipping_address`)),
  `status` enum('pending','confirmed','processing','shipping','completed','cancelled','refunded') DEFAULT 'pending',
  `payment_status` enum('unpaid','partial','paid','refunded','failed') DEFAULT 'unpaid',
  `payment_method` varchar(50) DEFAULT NULL,
  `subtotal` decimal(12,2) DEFAULT 0.00,
  `discount_total` decimal(12,2) DEFAULT 0.00,
  `shipping_fee` decimal(12,2) DEFAULT 0.00,
  `tax_total` decimal(12,2) DEFAULT 0.00,
  `grand_total` decimal(12,2) DEFAULT 0.00,
  `paid_amount` decimal(12,2) DEFAULT 0.00,
  `note` text DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `order_code` (`order_code`),
  KEY `fk_orders_customer` (`customer_id`),
  CONSTRAINT `fk_orders_customer` FOREIGN KEY (`customer_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- checkout_idempotency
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

-- order_details
CREATE TABLE IF NOT EXISTS `order_details` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned DEFAULT NULL,
  `product_name` varchar(200) NOT NULL,
  `product_sku` varchar(100) DEFAULT NULL,
  `product_image_url` varchar(255) DEFAULT NULL,
  `variant_id` varchar(100) DEFAULT NULL,
  `size` varchar(50) DEFAULT NULL,
  `color` varchar(50) DEFAULT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `unit_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  `discount_amount` decimal(12,2) DEFAULT 0.00,
  `total_price` decimal(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  KEY `fk_order_details_order` (`order_id`),
  KEY `fk_order_details_product` (`product_id`),
  CONSTRAINT `fk_order_details_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_order_details_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- order_histories
CREATE TABLE IF NOT EXISTS `order_histories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint(20) unsigned NOT NULL,
  `status` varchar(50) NOT NULL,
  `note` varchar(500) DEFAULT NULL,
  `changed_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_order_histories_order` (`order_id`),
  KEY `fk_order_histories_user` (`changed_by`),
  CONSTRAINT `fk_order_histories_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_order_histories_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- order_transactions
CREATE TABLE IF NOT EXISTS `order_transactions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint(20) unsigned NOT NULL,
  `transaction_code` varchar(100) NOT NULL,
  `provider` varchar(50) DEFAULT NULL,
  `method` varchar(50) DEFAULT NULL,
  `amount` decimal(12,2) DEFAULT 0.00,
  `status` varchar(50) DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_order_transactions_order` (`order_id`),
  CONSTRAINT `fk_order_transactions_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- payment_methods
CREATE TABLE IF NOT EXISTS `payment_methods` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `provider` varchar(50) DEFAULT NULL,
  `type` varchar(50) DEFAULT NULL,
  `description` varchar(500) DEFAULT NULL,
  `is_active` tinyint(1) DEFAULT 1,
  `config` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`config`)),
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- payment_transactions
CREATE TABLE IF NOT EXISTS `payment_transactions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint(20) unsigned NOT NULL,
  `payment_method_id` bigint(20) unsigned DEFAULT NULL,
  `transaction_code` varchar(100) NOT NULL,
  `provider` varchar(50) DEFAULT NULL,
  `method` varchar(50) DEFAULT NULL,
  `amount` decimal(12,2) DEFAULT 0.00,
  `currency` varchar(10) DEFAULT 'VND',
  `status` varchar(50) DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`metadata`)),
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_payment_transactions_order` (`order_id`),
  KEY `fk_payment_transactions_method` (`payment_method_id`),
  CONSTRAINT `fk_payment_transactions_method` FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_payment_transactions_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- payment_histories
CREATE TABLE IF NOT EXISTS `payment_histories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `transaction_id` bigint(20) unsigned NOT NULL,
  `status` varchar(50) NOT NULL,
  `note` varchar(500) DEFAULT NULL,
  `changed_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `fk_payment_histories_transaction` (`transaction_id`),
  KEY `fk_payment_histories_user` (`changed_by`),
  CONSTRAINT `fk_payment_histories_transaction` FOREIGN KEY (`transaction_id`) REFERENCES `payment_transactions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_payment_histories_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- phone_otps
CREATE TABLE IF NOT EXISTS `phone_otps` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `phone` varchar(20) NOT NULL,
  `otp_hash` varchar(255) NOT NULL,
  `expires_at` datetime NOT NULL,
  `consumed_at` datetime DEFAULT NULL,
  `attempts` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_phone_otps_phone_created` (`phone`,`created_at`),
  KEY `idx_phone_otps_expiry` (`expires_at`)
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- product_variants
CREATE TABLE IF NOT EXISTS `product_variants` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `product_id` bigint(20) unsigned NOT NULL,
  `sku` varchar(120) NOT NULL,
  `size` varchar(50) DEFAULT NULL,
  `color` varchar(50) DEFAULT NULL,
  `color_code` varchar(20) DEFAULT NULL,
  `price` decimal(12,2) DEFAULT NULL,
  `sale_price` decimal(12,2) DEFAULT NULL,
  `stock` int(11) NOT NULL DEFAULT 0,
  `sold` int(11) NOT NULL DEFAULT 0,
  `status` enum('active','inactive','out_of_stock') DEFAULT 'active',
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sku` (`sku`),
  KEY `idx_product_variants_product` (`product_id`),
  CONSTRAINT `fk_product_variants_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- vouchers
CREATE TABLE IF NOT EXISTS `vouchers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(50) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` varchar(500) DEFAULT NULL,
  `discount_type` enum('percentage','fixed') NOT NULL,
  `discount_value` decimal(12,2) NOT NULL DEFAULT 0.00,
  `max_discount_amount` decimal(12,2) DEFAULT NULL,
  `min_order_amount` decimal(12,2) DEFAULT 0.00,
  `quantity` int(11) DEFAULT 0,
  `used_quantity` int(11) DEFAULT 0,
  `starts_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `status` enum('active','inactive','expired') DEFAULT 'active',
  `conditions` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`conditions`)),
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- wishlist_items
CREATE TABLE IF NOT EXISTS `wishlist_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wishlist_user_product` (`user_id`,`product_id`),
  KEY `idx_wishlist_user` (`user_id`),
  KEY `idx_wishlist_product` (`product_id`),
  CONSTRAINT `fk_wishlist_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_wishlist_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB  DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- notifications
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT UNSIGNED NULL,
  `role` VARCHAR(40) NULL,
  `target_type` ENUM('user', 'role', 'all') NOT NULL DEFAULT 'user',
  `type` VARCHAR(60) NOT NULL DEFAULT 'system',
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `link` VARCHAR(500) NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notifications_user_read (user_id, is_read, created_at),
  INDEX idx_notifications_role_read (role, target_type, is_read, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- user_social_connections
CREATE TABLE IF NOT EXISTS `user_social_connections` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `provider` VARCHAR(32) NOT NULL,
  `provider_user_id` VARCHAR(191) NULL,
  `provider_email` VARCHAR(191) NULL,
  `display_name` VARCHAR(191) NULL,
  `avatar_url` VARCHAR(500) NULL,
  `linked_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_social_provider (user_id, provider),
  UNIQUE KEY uq_social_provider_identity (provider, provider_user_id),
  KEY idx_user_social_user_id (user_id),
  CONSTRAINT fk_user_social_connections_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- user_payment_methods
CREATE TABLE IF NOT EXISTS `user_payment_methods` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `type` VARCHAR(32) NOT NULL,
  `provider_name` VARCHAR(120) NULL,
  `account_holder_name` VARCHAR(120) NOT NULL,
  `masked_account_identifier` VARCHAR(120) NOT NULL,
  `verification_status` VARCHAR(32) NOT NULL DEFAULT 'unverified',
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_user_payment_methods_user_id (user_id),
  KEY idx_user_payment_methods_default (user_id, is_default),
  CONSTRAINT fk_user_payment_methods_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_user_payment_methods_user_fix
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- notification_reads
CREATE TABLE IF NOT EXISTS `notification_reads` (
  `notification_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `read_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (notification_id, user_id),
  INDEX idx_notification_reads_user (user_id, read_at),
  CONSTRAINT fk_notification_reads_notification FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_reads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- password_reset_tokens
CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `code_hash` VARCHAR(255) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_password_reset_user_created` (`user_id`, `created_at`),
  INDEX `idx_password_reset_expires` (`expires_at`),
  CONSTRAINT `fk_password_reset_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- customer_size_profiles
CREATE TABLE IF NOT EXISTS `customer_size_profiles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `profile_name` VARCHAR(80) NOT NULL,
  `gender` ENUM('unisex','male','female') NOT NULL DEFAULT 'unisex',
  `fit_preference` ENUM('slim','regular','relaxed') NOT NULL DEFAULT 'regular',
  `measurements` JSON NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_customer_size_profiles_user` (`user_id`,`deleted_at`,`updated_at`),
  CONSTRAINT `fk_customer_size_profiles_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- product_size_charts
CREATE TABLE IF NOT EXISTS `product_size_charts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `scope_type` ENUM('product','category','brand') NOT NULL,
  `scope_value` VARCHAR(191) NOT NULL,
  `gender` ENUM('unisex','male','female') NOT NULL DEFAULT 'unisex',
  `title` VARCHAR(160) NOT NULL,
  `measurement_type` ENUM('body','garment') NOT NULL DEFAULT 'body',
  `unit` VARCHAR(12) NOT NULL DEFAULT 'cm',
  `rows_json` JSON NOT NULL,
  `status` ENUM('active','inactive') NOT NULL DEFAULT 'active',
  `created_by` BIGINT UNSIGNED NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_product_size_charts_scope` (`scope_type`,`scope_value`,`gender`,`status`,`deleted_at`),
  KEY `idx_product_size_charts_status` (`status`,`updated_at`),
  CONSTRAINT `fk_product_size_charts_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_product_size_charts_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Add missing non-primary-key columns from the baseline and schema migrations.
-- TiDB supports ADD COLUMN IF NOT EXISTS; no existing column definition or value is changed.

-- IF MISSING: cart_items.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `cart_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `product_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `variant_id` varchar(100) DEFAULT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `variant_key` varchar(255) NOT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `size` varchar(50) DEFAULT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `color` varchar(80) DEFAULT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `product_name` varchar(200) NOT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `product_sku` varchar(100) DEFAULT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `product_image_url` varchar(255) DEFAULT NULL;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `unit_price` decimal(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `quantity` int(11) NOT NULL DEFAULT 1;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `total_price` decimal(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `is_selected` tinyint(1) NOT NULL DEFAULT 1;
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `cart_items` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();

-- IF MISSING: carts.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `carts` ADD COLUMN IF NOT EXISTS `user_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `carts` ADD COLUMN IF NOT EXISTS `status` enum('active','converted','abandoned') DEFAULT 'active';
ALTER TABLE `carts` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `carts` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `carts` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;

-- IF MISSING: categories.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `name` varchar(100) NOT NULL;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `slug` varchar(120) NOT NULL;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `description` varchar(500) DEFAULT NULL;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `parent_id` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `image_url` varchar(255) DEFAULT NULL;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `status` enum('active','inactive') DEFAULT 'active';
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `sort_order` int(11) DEFAULT 0;
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `categories` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;

-- IF MISSING: newsletter_subscribers.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `email` varchar(150) NOT NULL;
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `full_name` varchar(150) DEFAULT NULL;
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `source` varchar(50) DEFAULT 'website';
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `status` enum('subscribed','unsubscribed') DEFAULT 'subscribed';
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `unsubscribe_token` varchar(255) DEFAULT NULL;
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `subscribed_at` datetime DEFAULT NULL;
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `unsubscribed_at` datetime DEFAULT NULL;
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `newsletter_subscribers` ADD COLUMN IF NOT EXISTS `reviewed_at` DATETIME NULL;

ALTER TABLE `notification_reads` ADD COLUMN IF NOT EXISTS `notification_id` BIGINT UNSIGNED NOT NULL;
ALTER TABLE `notification_reads` ADD COLUMN IF NOT EXISTS `user_id` BIGINT UNSIGNED NOT NULL;
ALTER TABLE `notification_reads` ADD COLUMN IF NOT EXISTS `read_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- IF MISSING: notifications.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `user_id` BIGINT UNSIGNED NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `role` VARCHAR(40) NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `target_type` ENUM('user', 'role', 'all') NOT NULL DEFAULT 'user';
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `type` VARCHAR(60) NOT NULL DEFAULT 'system';
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `title` VARCHAR(180) NOT NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `message` TEXT NOT NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `link` VARCHAR(500) NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `is_read` TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `audience` ENUM('ADMIN', 'CUSTOMER') NOT NULL DEFAULT 'CUSTOMER';
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `dedupe_key` VARCHAR(160) NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `recipient_user_id` BIGINT UNSIGNED NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `related_id` BIGINT UNSIGNED NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `expires_at` DATETIME NULL;
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `status` VARCHAR(30) NOT NULL DEFAULT 'active';
ALTER TABLE `notifications` ADD COLUMN IF NOT EXISTS `event_key` VARCHAR(160) NULL;

-- IF MISSING: order_details.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `order_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `product_id` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `product_name` varchar(200) NOT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `product_sku` varchar(100) DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `product_image_url` varchar(255) DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `variant_id` varchar(100) DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `size` varchar(50) DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `color` varchar(50) DEFAULT NULL;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `quantity` int(11) NOT NULL DEFAULT 1;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `unit_price` decimal(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `discount_amount` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `order_details` ADD COLUMN IF NOT EXISTS `total_price` decimal(12,2) NOT NULL DEFAULT 0.00;

-- IF MISSING: order_histories.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `order_histories` ADD COLUMN IF NOT EXISTS `order_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `order_histories` ADD COLUMN IF NOT EXISTS `status` varchar(50) NOT NULL;
ALTER TABLE `order_histories` ADD COLUMN IF NOT EXISTS `note` varchar(500) DEFAULT NULL;
ALTER TABLE `order_histories` ADD COLUMN IF NOT EXISTS `changed_by` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `order_histories` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();

-- IF MISSING: order_transactions.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `order_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `transaction_code` varchar(100) NOT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `provider` varchar(50) DEFAULT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `method` varchar(50) DEFAULT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `amount` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `status` varchar(50) DEFAULT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `paid_at` datetime DEFAULT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `order_transactions` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();

-- IF MISSING: orders.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `order_code` varchar(50) NOT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `customer_id` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `customer_name` varchar(150) NOT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `customer_email` varchar(150) DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `customer_phone` varchar(20) DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `shipping_address` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `status` enum('pending','confirmed','processing','shipping','completed','cancelled','refunded') DEFAULT 'pending';
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `payment_status` enum('unpaid','partial','paid','refunded','failed') DEFAULT 'unpaid';
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `payment_method` varchar(50) DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `subtotal` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `discount_total` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `shipping_fee` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `tax_total` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `grand_total` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `paid_amount` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `note` text DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `discount_amount` DECIMAL(12,2) GENERATED ALWAYS AS (discount_total) VIRTUAL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `tax_amount` DECIMAL(12,2) GENERATED ALWAYS AS (tax_total) VIRTUAL;
ALTER TABLE `orders` ADD COLUMN IF NOT EXISTS `total_amount` DECIMAL(12,2) GENERATED ALWAYS AS (grand_total) VIRTUAL;

-- IF MISSING: password_reset_tokens.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `user_id` BIGINT UNSIGNED NOT NULL;
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `code_hash` VARCHAR(255) NOT NULL;
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `expires_at` DATETIME NOT NULL;
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `used_at` DATETIME NULL;
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `attempts` INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE `password_reset_tokens` ADD COLUMN IF NOT EXISTS `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- IF MISSING: payment_histories.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `payment_histories` ADD COLUMN IF NOT EXISTS `transaction_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `payment_histories` ADD COLUMN IF NOT EXISTS `status` varchar(50) NOT NULL;
ALTER TABLE `payment_histories` ADD COLUMN IF NOT EXISTS `note` varchar(500) DEFAULT NULL;
ALTER TABLE `payment_histories` ADD COLUMN IF NOT EXISTS `changed_by` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `payment_histories` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();

-- IF MISSING: payment_methods.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `code` varchar(50) NOT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `name` varchar(100) NOT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `provider` varchar(50) DEFAULT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `type` varchar(50) DEFAULT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `description` varchar(500) DEFAULT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `is_active` tinyint(1) DEFAULT 1;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `config` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `payment_methods` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;

-- IF MISSING: payment_transactions.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `order_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `payment_method_id` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `transaction_code` varchar(100) NOT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `provider` varchar(50) DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `method` varchar(50) DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `amount` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `currency` varchar(10) DEFAULT 'VND';
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `status` varchar(50) DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `paid_at` datetime DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `metadata` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `payment_transactions` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();

-- IF MISSING: phone_otps.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `phone` varchar(20) NOT NULL;
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `otp_hash` varchar(255) NOT NULL;
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `expires_at` datetime NOT NULL;
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `consumed_at` datetime DEFAULT NULL;
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `attempts` tinyint(3) unsigned NOT NULL DEFAULT 0;
ALTER TABLE `phone_otps` ADD COLUMN IF NOT EXISTS `created_at` datetime NOT NULL DEFAULT current_timestamp();

-- IF MISSING: product_variants.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `product_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `sku` varchar(120) NOT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `size` varchar(50) DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `color` varchar(50) DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `color_code` varchar(20) DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `price` decimal(12,2) DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `sale_price` decimal(12,2) DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `stock` int(11) NOT NULL DEFAULT 0;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `sold` int(11) NOT NULL DEFAULT 0;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `status` enum('active','inactive','out_of_stock') DEFAULT 'active';
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;
ALTER TABLE `product_variants` ADD COLUMN IF NOT EXISTS `image_url` VARCHAR(255) NULL;

-- IF MISSING: products.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `name` varchar(200) NOT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `slug` varchar(220) NOT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `sku` varchar(100) NOT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `category_id` bigint(20) unsigned DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `brand` varchar(100) DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `short_description` varchar(500) DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `description` text DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `price` decimal(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `sale_price` decimal(12,2) DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `stock` int(11) NOT NULL DEFAULT 0;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `sold` int(11) NOT NULL DEFAULT 0;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `status` enum('active','inactive','out_of_stock') DEFAULT 'active';
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `thumbnail_url` varchar(255) DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `gallery_urls` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `tags` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `product_attributes` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `rating_average` DECIMAL(3,2) NULL DEFAULT NULL;
ALTER TABLE `products` ADD COLUMN IF NOT EXISTS `rating_count` INT NOT NULL DEFAULT 0;

-- IF MISSING: user_payment_methods.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `user_id` BIGINT UNSIGNED NOT NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `type` VARCHAR(32) NOT NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `provider_name` VARCHAR(120) NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `account_holder_name` VARCHAR(120) NOT NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `masked_account_identifier` VARCHAR(120) NOT NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `verification_status` VARCHAR(32) NOT NULL DEFAULT 'unverified';
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `is_default` TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `deleted_at` TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE `user_payment_methods` ADD COLUMN IF NOT EXISTS `account_fingerprint` CHAR(64) NULL;

-- IF MISSING: user_social_connections.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `user_id` BIGINT UNSIGNED NOT NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `provider` VARCHAR(32) NOT NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `provider_user_id` VARCHAR(191) NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `provider_email` VARCHAR(191) NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `display_name` VARCHAR(191) NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `avatar_url` VARCHAR(500) NULL;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `linked_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE `user_social_connections` ADD COLUMN IF NOT EXISTS `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- IF MISSING: users.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `email` varchar(150) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `full_name` varchar(150) NOT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `phone` varchar(20) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `avatar_url` varchar(255) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `provider` varchar(30) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `provider_id` varchar(191) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `phone_verified_at` datetime DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `email_verified_at` datetime DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `password_hash` varchar(255) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `auth_version` int unsigned NOT NULL DEFAULT 0;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `role` enum('ADMIN','STAFF','CUSTOMER','GUEST') DEFAULT 'CUSTOMER';
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `permissions` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `status` enum('active','inactive','locked') DEFAULT 'active';
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `address_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `refresh_token_hash` varchar(255) DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `refresh_token_expires_at` datetime DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `last_login_at` datetime DEFAULT NULL;
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;

-- IF MISSING: vouchers.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `code` varchar(50) NOT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `name` varchar(150) NOT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `description` varchar(500) DEFAULT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `discount_type` enum('percentage','fixed') NOT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `discount_value` decimal(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `max_discount_amount` decimal(12,2) DEFAULT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `min_order_amount` decimal(12,2) DEFAULT 0.00;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `quantity` int(11) DEFAULT 0;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `used_quantity` int(11) DEFAULT 0;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `starts_at` datetime DEFAULT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `expires_at` datetime DEFAULT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `status` enum('active','inactive','expired') DEFAULT 'active';
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `conditions` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL;
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp();
ALTER TABLE `vouchers` ADD COLUMN IF NOT EXISTS `deleted_at` datetime DEFAULT NULL;

-- IF MISSING: wishlist_items.id is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.
ALTER TABLE `wishlist_items` ADD COLUMN IF NOT EXISTS `user_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `wishlist_items` ADD COLUMN IF NOT EXISTS `product_id` bigint(20) unsigned NOT NULL;
ALTER TABLE `wishlist_items` ADD COLUMN IF NOT EXISTS `created_at` datetime DEFAULT current_timestamp();

-- 3. Add missing secondary and unique indexes from baseline and schema migrations.
-- A unique-index operation stops safely if existing rows violate the required uniqueness.

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'cart_items' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'cart_items' AND column_name IN ('id')) = 1, 'ALTER TABLE `cart_items` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `uq_cart_items_variant` ON `cart_items` (cart_id,variant_key);
CREATE INDEX IF NOT EXISTS `fk_cart_items_product` ON `cart_items` (product_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'carts' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'carts' AND column_name IN ('id')) = 1, 'ALTER TABLE `carts` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `uq_carts_user_status` ON `carts` (user_id,status);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'categories' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'categories' AND column_name IN ('id')) = 1, 'ALTER TABLE `categories` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `slug` ON `categories` (slug);
CREATE INDEX IF NOT EXISTS `fk_categories_parent` ON `categories` (parent_id);
CREATE INDEX IF NOT EXISTS `idx_categories_parent_id` ON `categories` (parent_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'newsletter_subscribers' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'newsletter_subscribers' AND column_name IN ('id')) = 1, 'ALTER TABLE `newsletter_subscribers` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `email` ON `newsletter_subscribers` (email);
CREATE INDEX IF NOT EXISTS `idx_newsletter_reviewed_at` ON `newsletter_subscribers` (reviewed_at);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'notification_reads' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'notification_reads' AND column_name IN ('notification_id', 'user_id')) = 2, 'ALTER TABLE `notification_reads` ADD PRIMARY KEY (notification_id, user_id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `idx_notification_reads_user` ON `notification_reads` (user_id, read_at);

CREATE INDEX IF NOT EXISTS `idx_notifications_user_read` ON `notifications` (user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS `idx_notifications_role_read` ON `notifications` (role, target_type, is_read, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_notifications_dedupe` ON `notifications` (dedupe_key);
CREATE INDEX IF NOT EXISTS `idx_notifications_audience_created` ON `notifications` (audience, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_notifications_event_key` ON `notifications` (event_key);
CREATE INDEX IF NOT EXISTS `idx_notifications_scope` ON `notifications` (audience, type, status, expires_at, created_at);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_details' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'order_details' AND column_name IN ('id')) = 1, 'ALTER TABLE `order_details` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `fk_order_details_order` ON `order_details` (order_id);
CREATE INDEX IF NOT EXISTS `fk_order_details_product` ON `order_details` (product_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_histories' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'order_histories' AND column_name IN ('id')) = 1, 'ALTER TABLE `order_histories` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `fk_order_histories_order` ON `order_histories` (order_id);
CREATE INDEX IF NOT EXISTS `fk_order_histories_user` ON `order_histories` (changed_by);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_transactions' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'order_transactions' AND column_name IN ('id')) = 1, 'ALTER TABLE `order_transactions` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `fk_order_transactions_order` ON `order_transactions` (order_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'orders' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'orders' AND column_name IN ('id')) = 1, 'ALTER TABLE `orders` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `order_code` ON `orders` (order_code);
CREATE INDEX IF NOT EXISTS `fk_orders_customer` ON `orders` (customer_id);

CREATE INDEX IF NOT EXISTS `idx_password_reset_user_created` ON `password_reset_tokens` (user_id, created_at);
CREATE INDEX IF NOT EXISTS `idx_password_reset_expires` ON `password_reset_tokens` (expires_at);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_histories' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payment_histories' AND column_name IN ('id')) = 1, 'ALTER TABLE `payment_histories` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `fk_payment_histories_transaction` ON `payment_histories` (transaction_id);
CREATE INDEX IF NOT EXISTS `fk_payment_histories_user` ON `payment_histories` (changed_by);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_methods' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payment_methods' AND column_name IN ('id')) = 1, 'ALTER TABLE `payment_methods` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `code` ON `payment_methods` (code);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_transactions' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payment_transactions' AND column_name IN ('id')) = 1, 'ALTER TABLE `payment_transactions` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `fk_payment_transactions_order` ON `payment_transactions` (order_id);
CREATE INDEX IF NOT EXISTS `fk_payment_transactions_method` ON `payment_transactions` (payment_method_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'phone_otps' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'phone_otps' AND column_name IN ('id')) = 1, 'ALTER TABLE `phone_otps` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `idx_phone_otps_phone_created` ON `phone_otps` (phone,created_at);
CREATE INDEX IF NOT EXISTS `idx_phone_otps_expiry` ON `phone_otps` (expires_at);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'product_variants' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'product_variants' AND column_name IN ('id')) = 1, 'ALTER TABLE `product_variants` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `sku` ON `product_variants` (sku);
CREATE INDEX IF NOT EXISTS `idx_product_variants_product` ON `product_variants` (product_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'products' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'products' AND column_name IN ('id')) = 1, 'ALTER TABLE `products` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `slug` ON `products` (slug);
CREATE UNIQUE INDEX IF NOT EXISTS `sku` ON `products` (sku);
CREATE INDEX IF NOT EXISTS `fk_products_category` ON `products` (category_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'user_payment_methods' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'user_payment_methods' AND column_name IN ('id')) = 1, 'ALTER TABLE `user_payment_methods` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE INDEX IF NOT EXISTS `idx_user_payment_methods_user_id` ON `user_payment_methods` (user_id);
CREATE INDEX IF NOT EXISTS `idx_user_payment_methods_default` ON `user_payment_methods` (user_id, is_default);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_user_payment_methods_fingerprint` ON `user_payment_methods` (user_id, type, account_fingerprint);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'user_social_connections' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'user_social_connections' AND column_name IN ('id')) = 1, 'ALTER TABLE `user_social_connections` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `uq_user_social_provider` ON `user_social_connections` (user_id, provider);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_social_provider_identity` ON `user_social_connections` (provider, provider_user_id);
CREATE INDEX IF NOT EXISTS `idx_user_social_user_id` ON `user_social_connections` (user_id);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'users' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name IN ('id')) = 1, 'ALTER TABLE `users` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `email` ON `users` (email);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_users_provider_identity` ON `users` (provider,provider_id);
CREATE UNIQUE INDEX IF NOT EXISTS `uq_users_phone` ON `users` (phone);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'vouchers' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'vouchers' AND column_name IN ('id')) = 1, 'ALTER TABLE `vouchers` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `code` ON `vouchers` (code);

-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'wishlist_items' AND constraint_type = 'PRIMARY KEY'),
  'SELECT 1',
  IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'wishlist_items' AND column_name IN ('id')) = 1, 'ALTER TABLE `wishlist_items` ADD PRIMARY KEY (id)', 'SELECT 1')
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
CREATE UNIQUE INDEX IF NOT EXISTS `uq_wishlist_user_product` ON `wishlist_items` (user_id,product_id);
CREATE INDEX IF NOT EXISTS `idx_wishlist_user` ON `wishlist_items` (user_id);
CREATE INDEX IF NOT EXISTS `idx_wishlist_product` ON `wishlist_items` (product_id);

-- 4. Add missing foreign keys from baseline and migration definitions.
-- Existing orphan rows cause TiDB to reject the DDL without deleting or rewriting them.

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'cart_items' AND constraint_name = 'fk_cart_items_cart' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `cart_items` ADD CONSTRAINT `fk_cart_items_cart` FOREIGN KEY (cart_id) REFERENCES `carts` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'cart_items' AND constraint_name = 'fk_cart_items_product' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `cart_items` ADD CONSTRAINT `fk_cart_items_product` FOREIGN KEY (product_id) REFERENCES `products` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'carts' AND constraint_name = 'fk_carts_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `carts` ADD CONSTRAINT `fk_carts_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'categories' AND constraint_name = 'fk_categories_parent' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `categories` ADD CONSTRAINT `fk_categories_parent` FOREIGN KEY (parent_id) REFERENCES `categories` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'categories' AND constraint_name = 'fk_categories_parent_self' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `categories` ADD CONSTRAINT `fk_categories_parent_self` FOREIGN KEY (parent_id) REFERENCES `categories` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'notification_reads' AND constraint_name = 'fk_notification_reads_notification' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `notification_reads` ADD CONSTRAINT `fk_notification_reads_notification` FOREIGN KEY (notification_id) REFERENCES `notifications` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'notification_reads' AND constraint_name = 'fk_notification_reads_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `notification_reads` ADD CONSTRAINT `fk_notification_reads_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'notifications' AND constraint_name = 'fk_notifications_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `notifications` ADD CONSTRAINT `fk_notifications_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_details' AND constraint_name = 'fk_order_details_order' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `order_details` ADD CONSTRAINT `fk_order_details_order` FOREIGN KEY (order_id) REFERENCES `orders` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_details' AND constraint_name = 'fk_order_details_product' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `order_details` ADD CONSTRAINT `fk_order_details_product` FOREIGN KEY (product_id) REFERENCES `products` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_histories' AND constraint_name = 'fk_order_histories_order' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `order_histories` ADD CONSTRAINT `fk_order_histories_order` FOREIGN KEY (order_id) REFERENCES `orders` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_histories' AND constraint_name = 'fk_order_histories_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `order_histories` ADD CONSTRAINT `fk_order_histories_user` FOREIGN KEY (changed_by) REFERENCES `users` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'order_transactions' AND constraint_name = 'fk_order_transactions_order' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `order_transactions` ADD CONSTRAINT `fk_order_transactions_order` FOREIGN KEY (order_id) REFERENCES `orders` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'orders' AND constraint_name = 'fk_orders_customer' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `orders` ADD CONSTRAINT `fk_orders_customer` FOREIGN KEY (customer_id) REFERENCES `users` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'password_reset_tokens' AND constraint_name = 'fk_password_reset_tokens_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `fk_password_reset_tokens_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_histories' AND constraint_name = 'fk_payment_histories_transaction' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `payment_histories` ADD CONSTRAINT `fk_payment_histories_transaction` FOREIGN KEY (transaction_id) REFERENCES `payment_transactions` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_histories' AND constraint_name = 'fk_payment_histories_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `payment_histories` ADD CONSTRAINT `fk_payment_histories_user` FOREIGN KEY (changed_by) REFERENCES `users` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_transactions' AND constraint_name = 'fk_payment_transactions_method' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `payment_transactions` ADD CONSTRAINT `fk_payment_transactions_method` FOREIGN KEY (payment_method_id) REFERENCES `payment_methods` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_transactions' AND constraint_name = 'fk_payment_transactions_order' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `payment_transactions` ADD CONSTRAINT `fk_payment_transactions_order` FOREIGN KEY (order_id) REFERENCES `orders` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'product_variants' AND constraint_name = 'fk_product_variants_product' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `product_variants` ADD CONSTRAINT `fk_product_variants_product` FOREIGN KEY (product_id) REFERENCES `products` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'products' AND constraint_name = 'fk_products_category' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `products` ADD CONSTRAINT `fk_products_category` FOREIGN KEY (category_id) REFERENCES `categories` (id) ON DELETE SET NULL'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'user_payment_methods' AND constraint_name = 'fk_user_payment_methods_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `user_payment_methods` ADD CONSTRAINT `fk_user_payment_methods_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'user_payment_methods' AND constraint_name = 'fk_user_payment_methods_user_fix' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `user_payment_methods` ADD CONSTRAINT `fk_user_payment_methods_user_fix` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'user_social_connections' AND constraint_name = 'fk_user_social_connections_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `user_social_connections` ADD CONSTRAINT `fk_user_social_connections_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'wishlist_items' AND constraint_name = 'fk_wishlist_product' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `wishlist_items` ADD CONSTRAINT `fk_wishlist_product` FOREIGN KEY (product_id) REFERENCES `products` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
SET @repair_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'wishlist_items' AND constraint_name = 'fk_wishlist_user' AND constraint_type = 'FOREIGN KEY'),
  'SELECT 1',
  'ALTER TABLE `wishlist_items` ADD CONSTRAINT `fk_wishlist_user` FOREIGN KEY (user_id) REFERENCES `users` (id) ON DELETE CASCADE'
);
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

-- 5. Verification queries: each result set should be empty after a complete successful run.
SELECT expected.table_name, expected.table_type
FROM (
  SELECT 'cart_items' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'carts' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'categories' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'notification_reads' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'notifications' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'order_details' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'order_histories' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'order_transactions' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'orders' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'payment_histories' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'payment_methods' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'payment_transactions' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'phone_otps' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'product_variants' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'products' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'user_social_connections' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'users' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'vouchers' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type UNION ALL
  SELECT 'wishlist_items' AS table_name, 'BASELINE_OR_MIGRATION' AS table_type
) AS expected
LEFT JOIN information_schema.tables actual
  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name
WHERE actual.table_name IS NULL;

SELECT expected.table_name, expected.column_name
FROM (
  SELECT 'cart_items' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'cart_id' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'product_id' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'variant_id' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'variant_key' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'size' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'color' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'product_name' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'product_sku' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'product_image_url' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'unit_price' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'quantity' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'total_price' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'is_selected' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'cart_items' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'carts' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'name' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'slug' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'description' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'parent_id' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'image_url' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'sort_order' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'categories' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'email' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'full_name' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'source' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'unsubscribe_token' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'subscribed_at' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'unsubscribed_at' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'reviewed_at' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'order_id' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'product_id' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'product_name' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'product_sku' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'product_image_url' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'variant_id' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'size' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'color' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'quantity' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'unit_price' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'discount_amount' AS column_name UNION ALL
  SELECT 'order_details' AS table_name, 'total_price' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'order_id' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'note' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'changed_by' AS column_name UNION ALL
  SELECT 'order_histories' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'order_id' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'transaction_code' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'provider' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'method' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'amount' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'paid_at' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'metadata' AS column_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'order_code' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'customer_id' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'customer_name' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'customer_email' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'customer_phone' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'shipping_address' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'payment_status' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'payment_method' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'subtotal' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'discount_total' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'shipping_fee' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'tax_total' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'grand_total' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'paid_amount' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'note' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'discount_amount' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'tax_amount' AS column_name UNION ALL
  SELECT 'orders' AS table_name, 'total_amount' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'transaction_id' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'note' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'changed_by' AS column_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'code' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'name' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'provider' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'type' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'description' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'is_active' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'config' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'order_id' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'payment_method_id' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'transaction_code' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'provider' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'method' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'amount' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'currency' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'paid_at' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'metadata' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'phone' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'otp_hash' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'expires_at' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'consumed_at' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'attempts' AS column_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'product_id' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'sku' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'size' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'color' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'color_code' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'price' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'sale_price' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'stock' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'sold' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'product_variants' AS table_name, 'image_url' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'name' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'slug' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'sku' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'category_id' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'brand' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'short_description' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'description' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'price' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'sale_price' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'stock' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'sold' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'thumbnail_url' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'gallery_urls' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'tags' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'product_attributes' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'rating_average' AS column_name UNION ALL
  SELECT 'products' AS table_name, 'rating_count' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'email' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'full_name' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'phone' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'avatar_url' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'provider' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'provider_id' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'phone_verified_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'email_verified_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'password_hash' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'role' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'permissions' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'address_json' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'refresh_token_hash' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'refresh_token_expires_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'last_login_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'users' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'code' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'name' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'description' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'discount_type' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'discount_value' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'max_discount_amount' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'min_order_amount' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'quantity' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'used_quantity' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'starts_at' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'expires_at' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'conditions' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'vouchers' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'product_id' AS column_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'role' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'target_type' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'type' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'title' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'message' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'link' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'is_read' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'audience' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'dedupe_key' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'recipient_user_id' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'related_id' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'expires_at' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'status' AS column_name UNION ALL
  SELECT 'notifications' AS table_name, 'event_key' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'provider' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'provider_user_id' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'provider_email' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'display_name' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'avatar_url' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'linked_at' AS column_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'type' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'provider_name' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'account_holder_name' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'masked_account_identifier' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'verification_status' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'is_default' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'created_at' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'updated_at' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'deleted_at' AS column_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'account_fingerprint' AS column_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'notification_id' AS column_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'read_at' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'id' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'user_id' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'code_hash' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'expires_at' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'used_at' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'attempts' AS column_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'created_at' AS column_name
) AS expected
LEFT JOIN information_schema.columns actual
  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.column_name = expected.column_name
WHERE actual.column_name IS NULL;

SELECT expected.table_name, expected.index_name
FROM (
  SELECT 'cart_items' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'cart_items' AS table_name, 'uq_cart_items_variant' AS index_name UNION ALL
  SELECT 'cart_items' AS table_name, 'fk_cart_items_product' AS index_name UNION ALL
  SELECT 'carts' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'carts' AS table_name, 'uq_carts_user_status' AS index_name UNION ALL
  SELECT 'categories' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'categories' AS table_name, 'slug' AS index_name UNION ALL
  SELECT 'categories' AS table_name, 'fk_categories_parent' AS index_name UNION ALL
  SELECT 'categories' AS table_name, 'idx_categories_parent_id' AS index_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'email' AS index_name UNION ALL
  SELECT 'newsletter_subscribers' AS table_name, 'idx_newsletter_reviewed_at' AS index_name UNION ALL
  SELECT 'order_details' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'order_details' AS table_name, 'fk_order_details_order' AS index_name UNION ALL
  SELECT 'order_details' AS table_name, 'fk_order_details_product' AS index_name UNION ALL
  SELECT 'order_histories' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'order_histories' AS table_name, 'fk_order_histories_order' AS index_name UNION ALL
  SELECT 'order_histories' AS table_name, 'fk_order_histories_user' AS index_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'fk_order_transactions_order' AS index_name UNION ALL
  SELECT 'orders' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'orders' AS table_name, 'order_code' AS index_name UNION ALL
  SELECT 'orders' AS table_name, 'fk_orders_customer' AS index_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'fk_payment_histories_transaction' AS index_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'fk_payment_histories_user' AS index_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'payment_methods' AS table_name, 'code' AS index_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'fk_payment_transactions_order' AS index_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'fk_payment_transactions_method' AS index_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'idx_phone_otps_phone_created' AS index_name UNION ALL
  SELECT 'phone_otps' AS table_name, 'idx_phone_otps_expiry' AS index_name UNION ALL
  SELECT 'product_variants' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'product_variants' AS table_name, 'sku' AS index_name UNION ALL
  SELECT 'product_variants' AS table_name, 'idx_product_variants_product' AS index_name UNION ALL
  SELECT 'products' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'products' AS table_name, 'slug' AS index_name UNION ALL
  SELECT 'products' AS table_name, 'sku' AS index_name UNION ALL
  SELECT 'products' AS table_name, 'fk_products_category' AS index_name UNION ALL
  SELECT 'users' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'users' AS table_name, 'email' AS index_name UNION ALL
  SELECT 'users' AS table_name, 'uq_users_provider_identity' AS index_name UNION ALL
  SELECT 'users' AS table_name, 'uq_users_phone' AS index_name UNION ALL
  SELECT 'vouchers' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'vouchers' AS table_name, 'code' AS index_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'uq_wishlist_user_product' AS index_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'idx_wishlist_user' AS index_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'idx_wishlist_product' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'idx_notifications_user_read' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'idx_notifications_role_read' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'uq_notifications_dedupe' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'idx_notifications_audience_created' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'uq_notifications_event_key' AS index_name UNION ALL
  SELECT 'notifications' AS table_name, 'idx_notifications_scope' AS index_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'uq_user_social_provider' AS index_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'uq_social_provider_identity' AS index_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'idx_user_social_user_id' AS index_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'idx_user_payment_methods_user_id' AS index_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'idx_user_payment_methods_default' AS index_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'uq_user_payment_methods_fingerprint' AS index_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'PRIMARY' AS index_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'idx_notification_reads_user' AS index_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'idx_password_reset_user_created' AS index_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'idx_password_reset_expires' AS index_name
) AS expected
LEFT JOIN information_schema.statistics actual
  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.index_name = expected.index_name
WHERE actual.index_name IS NULL;

SELECT expected.table_name, expected.constraint_name
FROM (
  SELECT 'cart_items' AS table_name, 'fk_cart_items_cart' AS constraint_name UNION ALL
  SELECT 'cart_items' AS table_name, 'fk_cart_items_product' AS constraint_name UNION ALL
  SELECT 'carts' AS table_name, 'fk_carts_user' AS constraint_name UNION ALL
  SELECT 'categories' AS table_name, 'fk_categories_parent' AS constraint_name UNION ALL
  SELECT 'categories' AS table_name, 'fk_categories_parent_self' AS constraint_name UNION ALL
  SELECT 'order_details' AS table_name, 'fk_order_details_order' AS constraint_name UNION ALL
  SELECT 'order_details' AS table_name, 'fk_order_details_product' AS constraint_name UNION ALL
  SELECT 'order_histories' AS table_name, 'fk_order_histories_order' AS constraint_name UNION ALL
  SELECT 'order_histories' AS table_name, 'fk_order_histories_user' AS constraint_name UNION ALL
  SELECT 'order_transactions' AS table_name, 'fk_order_transactions_order' AS constraint_name UNION ALL
  SELECT 'orders' AS table_name, 'fk_orders_customer' AS constraint_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'fk_payment_histories_transaction' AS constraint_name UNION ALL
  SELECT 'payment_histories' AS table_name, 'fk_payment_histories_user' AS constraint_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'fk_payment_transactions_method' AS constraint_name UNION ALL
  SELECT 'payment_transactions' AS table_name, 'fk_payment_transactions_order' AS constraint_name UNION ALL
  SELECT 'product_variants' AS table_name, 'fk_product_variants_product' AS constraint_name UNION ALL
  SELECT 'products' AS table_name, 'fk_products_category' AS constraint_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'fk_wishlist_product' AS constraint_name UNION ALL
  SELECT 'wishlist_items' AS table_name, 'fk_wishlist_user' AS constraint_name UNION ALL
  SELECT 'notifications' AS table_name, 'fk_notifications_user' AS constraint_name UNION ALL
  SELECT 'user_social_connections' AS table_name, 'fk_user_social_connections_user' AS constraint_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'fk_user_payment_methods_user' AS constraint_name UNION ALL
  SELECT 'user_payment_methods' AS table_name, 'fk_user_payment_methods_user_fix' AS constraint_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'fk_notification_reads_notification' AS constraint_name UNION ALL
  SELECT 'notification_reads' AS table_name, 'fk_notification_reads_user' AS constraint_name UNION ALL
  SELECT 'password_reset_tokens' AS table_name, 'fk_password_reset_tokens_user' AS constraint_name
) AS expected
LEFT JOIN information_schema.table_constraints actual
  ON actual.constraint_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.constraint_name = expected.constraint_name AND actual.constraint_type = 'FOREIGN KEY'
WHERE actual.constraint_name IS NULL;

-- Admin account audit: inspect roles/status/password presence without exposing password hashes.
SELECT id, email, role, status, (password_hash IS NOT NULL AND password_hash <> '') AS has_password, permissions
FROM users WHERE role IN ('ADMIN', 'STAFF') AND deleted_at IS NULL ORDER BY id;

-- Review SHOW CREATE TABLE for type/default drift; the script never changes existing column definitions.
-- This script restores schema only. It does not restore user/admin/product/order/payment rows from the old dump.
-- Run the selected, reviewed data migrations separately only after confirming their intended effects.
