-- Add an optional service-area field to shipper profiles without changing existing records.
-- Existing profiles remain valid with a NULL area until an administrator fills it in.
SET @has_service_area := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipper_profiles' AND COLUMN_NAME = 'service_area'
);
SET @sql := IF(@has_service_area = 0, 'ALTER TABLE shipper_profiles ADD COLUMN service_area VARCHAR(255) NULL AFTER vehicle_plate', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;