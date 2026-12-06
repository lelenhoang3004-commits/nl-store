-- N&L Size Assistant additive schema.
-- Review and apply only after an approved, verified production backup.
-- This migration creates new tables only; it does not modify or backfill existing data.

CREATE TABLE IF NOT EXISTS customer_size_profiles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  profile_name VARCHAR(80) NOT NULL,
  gender ENUM('unisex', 'male', 'female') NOT NULL DEFAULT 'unisex',
  fit_preference ENUM('slim', 'regular', 'relaxed') NOT NULL DEFAULT 'regular',
  measurements JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_customer_size_profiles_user (user_id, deleted_at, updated_at),
  CONSTRAINT fk_customer_size_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_size_charts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope_type ENUM('product', 'category', 'brand') NOT NULL,
  scope_value VARCHAR(191) NOT NULL,
  gender ENUM('unisex', 'male', 'female') NOT NULL DEFAULT 'unisex',
  title VARCHAR(160) NOT NULL,
  measurement_type ENUM('body', 'garment') NOT NULL DEFAULT 'body',
  unit VARCHAR(12) NOT NULL DEFAULT 'cm',
  rows_json JSON NOT NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_product_size_charts_scope (scope_type, scope_value, gender, status, deleted_at),
  KEY idx_product_size_charts_status (status, updated_at),
  CONSTRAINT fk_product_size_charts_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_product_size_charts_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
