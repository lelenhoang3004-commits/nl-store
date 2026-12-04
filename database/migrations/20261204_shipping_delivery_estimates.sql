-- Persist the promised delivery window per shipment without rewriting legacy rows.
-- Apply to production only after owner approval and a current restorable backup.

SET @has_estimated_delivery_days := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipments' AND COLUMN_NAME = 'estimated_delivery_days'
);
SET @sql := IF(
  @has_estimated_delivery_days = 0,
  'ALTER TABLE shipments ADD COLUMN estimated_delivery_days TINYINT UNSIGNED NULL AFTER attempt_count',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_estimated_delivery_date := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipments' AND COLUMN_NAME = 'estimated_delivery_date'
);
SET @sql := IF(
  @has_estimated_delivery_date = 0,
  'ALTER TABLE shipments ADD COLUMN estimated_delivery_date DATE NULL AFTER estimated_delivery_days',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
