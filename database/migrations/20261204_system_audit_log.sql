-- Append-only audit records for important security and business changes.
-- No credentials, tokens, OTPs, or payment details are stored in this table.
-- Retention policy: keep records for 730 days; cleanup is an explicit batched operation.
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id BIGINT UNSIGNED NULL,
  actor_role VARCHAR(24) NOT NULL DEFAULT 'SYSTEM',
  module_key VARCHAR(32) NOT NULL,
  action_code VARCHAR(64) NOT NULL,
  entity_type VARCHAR(48) NULL,
  entity_id VARCHAR(64) NULL,
  entity_label VARCHAR(180) NULL,
  outcome ENUM('success', 'failure') NOT NULL DEFAULT 'success',
  severity ENUM('info', 'success', 'warning', 'critical') NOT NULL DEFAULT 'info',
  summary VARCHAR(500) NOT NULL DEFAULT '',
  changes_json JSON NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_created (created_at, id),
  KEY idx_audit_actor_created (actor_id, created_at, id),
  KEY idx_audit_module_action_created (module_key, action_code, created_at, id),
  KEY idx_audit_result_severity_created (outcome, severity, created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
