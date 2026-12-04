-- Store a shipper's province-wide or ward-level delivery coverage.
-- Additive only; existing service_area text and shipper profiles remain untouched.
-- Apply to production only after owner approval and a current restorable backup.
CREATE TABLE IF NOT EXISTS shipper_service_areas (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shipper_id BIGINT UNSIGNED NOT NULL,
  region_level ENUM('province', 'ward') NOT NULL,
  region_code VARCHAR(16) NOT NULL,
  province_code VARCHAR(16) NOT NULL,
  region_name VARCHAR(150) NOT NULL,
  province_name VARCHAR(150) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shipper_service_region (shipper_id, region_level, region_code),
  KEY idx_shipper_service_region_match (region_level, region_code, shipper_id),
  KEY idx_shipper_service_region_province (province_code, shipper_id),
  CONSTRAINT fk_shipper_service_areas_profile
    FOREIGN KEY (shipper_id) REFERENCES shipper_profiles(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
