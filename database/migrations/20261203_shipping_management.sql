-- Add the isolated Shipper role and transactional shipment/COD history tables.
-- Existing users, orders, payment status, and inventory balances are preserved.
-- Apply to production only after owner approval and a current restorable backup.

ALTER TABLE users
  MODIFY COLUMN role ENUM('ADMIN', 'STAFF', 'CUSTOMER', 'GUEST', 'SHIPPER') DEFAULT 'CUSTOMER';

CREATE TABLE IF NOT EXISTS shipper_profiles (
  user_id BIGINT UNSIGNED NOT NULL,
  vehicle_type VARCHAR(80) NULL,
  vehicle_plate VARCHAR(32) NULL,
  is_available TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  KEY idx_shipper_profiles_available (is_available),
  CONSTRAINT fk_shipper_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shipments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  shipper_id BIGINT UNSIGNED NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'unassigned',
  attempt_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  failure_reason VARCHAR(500) NULL,
  proof_image_url VARCHAR(1000) NULL,
  assigned_at DATETIME NULL,
  accepted_at DATETIME NULL,
  picked_up_at DATETIME NULL,
  in_transit_at DATETIME NULL,
  delivered_at DATETIME NULL,
  failed_at DATETIME NULL,
  returned_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shipments_order (order_id),
  KEY idx_shipments_shipper_status (shipper_id, status, updated_at),
  KEY idx_shipments_status_updated (status, updated_at),
  CONSTRAINT fk_shipments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_shipments_shipper FOREIGN KEY (shipper_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shipment_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shipment_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NULL,
  actor_role VARCHAR(20) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  previous_status VARCHAR(24) NULL,
  next_status VARCHAR(24) NULL,
  note VARCHAR(500) NULL,
  metadata JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shipment_events_shipment (shipment_id, created_at, id),
  KEY idx_shipment_events_order (order_id, created_at),
  KEY idx_shipment_events_actor (actor_id, event_type, created_at),
  CONSTRAINT fk_shipment_events_shipment FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,
  CONSTRAINT fk_shipment_events_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_shipment_events_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shipment_cod_collections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shipment_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  expected_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  collected_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('pending', 'collected', 'reconciled', 'void') NOT NULL DEFAULT 'pending',
  collected_by BIGINT UNSIGNED NULL,
  reconciled_by BIGINT UNSIGNED NULL,
  collected_at DATETIME NULL,
  reconciled_at DATETIME NULL,
  note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shipment_cod_shipment (shipment_id),
  KEY idx_shipment_cod_status_created (status, created_at),
  CONSTRAINT fk_shipment_cod_shipment FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,
  CONSTRAINT fk_shipment_cod_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_shipment_cod_collected_by FOREIGN KEY (collected_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_shipment_cod_reconciled_by FOREIGN KEY (reconciled_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
