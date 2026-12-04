-- Add supplier catalog, purchase receipts, and payable records without backfilling
-- historical costs or changing existing product selling prices or stock balances.
-- Apply to production only after owner approval and a current restorable backup.

SET @has_product_cost_price := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'cost_price'
);
SET @sql := IF(@has_product_cost_price = 0,
  'ALTER TABLE products ADD COLUMN cost_price DECIMAL(12,2) NULL AFTER sale_price',
  'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_variant_cost_price := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_variants' AND COLUMN_NAME = 'cost_price'
);
SET @sql := IF(@has_variant_cost_price = 0,
  'ALTER TABLE product_variants ADD COLUMN cost_price DECIMAL(12,2) NULL AFTER sale_price',
  'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_order_unit_cost_snapshot := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_details' AND COLUMN_NAME = 'unit_cost_snapshot'
);
SET @sql := IF(@has_order_unit_cost_snapshot = 0,
  'ALTER TABLE order_details ADD COLUMN unit_cost_snapshot DECIMAL(12,2) NULL AFTER unit_price',
  'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  contact_name VARCHAR(150) NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(180) NULL,
  address VARCHAR(500) NULL,
  notes VARCHAR(1000) NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_code (supplier_code),
  KEY idx_suppliers_status_name (status, name, id),
  KEY idx_suppliers_phone (phone),
  CONSTRAINT fk_suppliers_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS supplier_catalog (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  variant_id BIGINT UNSIGNED NULL,
  target_key VARCHAR(40) NOT NULL,
  supplier_sku VARCHAR(120) NULL,
  unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  minimum_order_quantity INT UNSIGNED NOT NULL DEFAULT 1,
  is_preferred TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_supplier_catalog_target (supplier_id, target_key),
  KEY idx_supplier_catalog_product (product_id, variant_id),
  CONSTRAINT fk_supplier_catalog_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_supplier_catalog_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT fk_supplier_catalog_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS supplier_receipts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_code VARCHAR(50) NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  status ENUM('draft', 'confirmed', 'cancelled') NOT NULL DEFAULT 'draft',
  total_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  amount_paid DECIMAL(14,2) NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(80) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  note VARCHAR(1000) NULL,
  created_by BIGINT UNSIGNED NULL,
  confirmed_by BIGINT UNSIGNED NULL,
  confirmed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_supplier_receipts_code (receipt_code),
  UNIQUE KEY uq_supplier_receipts_idempotency (idempotency_key),
  KEY idx_supplier_receipts_supplier_created (supplier_id, created_at, id),
  KEY idx_supplier_receipts_status_created (status, created_at, id),
  CONSTRAINT fk_supplier_receipts_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_supplier_receipts_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_supplier_receipts_confirmer FOREIGN KEY (confirmed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS supplier_receipt_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_id BIGINT UNSIGNED NOT NULL,
  catalog_id BIGINT UNSIGNED NULL,
  product_id BIGINT UNSIGNED NULL,
  variant_id BIGINT UNSIGNED NULL,
  product_name_snapshot VARCHAR(200) NOT NULL,
  sku_snapshot VARCHAR(120) NULL,
  size_snapshot VARCHAR(50) NULL,
  color_snapshot VARCHAR(80) NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_cost DECIMAL(12,2) NOT NULL,
  line_total DECIMAL(14,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_supplier_receipt_catalog (receipt_id, catalog_id),
  KEY idx_supplier_receipt_items_product (product_id, variant_id),
  CONSTRAINT fk_supplier_receipt_items_receipt FOREIGN KEY (receipt_id) REFERENCES supplier_receipts(id) ON DELETE CASCADE,
  CONSTRAINT fk_supplier_receipt_items_catalog FOREIGN KEY (catalog_id) REFERENCES supplier_catalog(id) ON DELETE SET NULL,
  CONSTRAINT fk_supplier_receipt_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT fk_supplier_receipt_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS supplier_receipt_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_id BIGINT UNSIGNED NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  method VARCHAR(32) NOT NULL,
  external_reference VARCHAR(120) NULL,
  idempotency_key VARCHAR(80) NOT NULL,
  note VARCHAR(500) NULL,
  recorded_by BIGINT UNSIGNED NULL,
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_supplier_receipt_payments_reference (external_reference),
  UNIQUE KEY uq_supplier_receipt_payments_idempotency (idempotency_key),
  KEY idx_supplier_receipt_payments_receipt (receipt_id, recorded_at, id),
  KEY idx_supplier_receipt_payments_supplier (supplier_id, recorded_at),
  CONSTRAINT fk_supplier_receipt_payments_receipt FOREIGN KEY (receipt_id) REFERENCES supplier_receipts(id) ON DELETE RESTRICT,
  CONSTRAINT fk_supplier_receipt_payments_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_supplier_receipt_payments_recorder FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
