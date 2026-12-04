-- Reuse the existing products.brand values and add a managed catalog around them.
-- Existing product rows and their brand labels remain unchanged.
-- Apply to production only after owner approval and a restorable backup.

CREATE TABLE IF NOT EXISTS brands (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(180) NOT NULL,
  slug VARCHAR(220) NOT NULL,
  logo_url VARCHAR(1000) NULL,
  description TEXT NULL,
  origin VARCHAR(120) NULL,
  website VARCHAR(500) NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_brands_slug (slug),
  UNIQUE KEY uq_brands_name (name),
  KEY idx_brands_status_featured_sort (status, is_featured, sort_order, name),
  CONSTRAINT fk_brands_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO brands (name, slug, status)
SELECT DISTINCT TRIM(p.brand), CONCAT('legacy-', SHA2(LOWER(TRIM(p.brand)), 256)), 'active'
FROM products p
WHERE p.brand IS NOT NULL AND TRIM(p.brand) <> '' AND p.deleted_at IS NULL;
