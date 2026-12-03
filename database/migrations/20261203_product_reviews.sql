-- Product reviews are linked to a purchased order line. The new review/media schema is additive.
-- The only existing values changed are unverified product rating/count summaries.
-- Apply to production only after the owner verifies a restorable TiDB backup.

CREATE TABLE IF NOT EXISTS product_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_detail_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment TEXT NULL,
  status ENUM('published', 'hidden') NOT NULL DEFAULT 'published',
  store_reply TEXT NULL,
  store_reply_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_reviews_order_detail (order_detail_id),
  KEY idx_product_reviews_product_status_created (product_id, status, created_at),
  KEY idx_product_reviews_customer_created (customer_id, created_at),
  KEY idx_product_reviews_status_rating (status, rating),
  KEY idx_product_reviews_status_created (status, created_at),
  KEY idx_product_reviews_status_product (status, product_id),
  CONSTRAINT fk_product_reviews_order_detail FOREIGN KEY (order_detail_id) REFERENCES order_details(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_reviews_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_reviews_customer FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_product_reviews_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS product_review_media (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  review_id BIGINT UNSIGNED NOT NULL,
  media_type ENUM('image', 'video') NOT NULL,
  url VARCHAR(1000) NOT NULL,
  object_key VARCHAR(500) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product_review_media_review_order (review_id, sort_order),
  CONSTRAINT fk_product_review_media_review FOREIGN KEY (review_id) REFERENCES product_reviews(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Clear the old unverified rating cache after both review tables are present.
-- Keep product timestamps unchanged; no order, customer, product content, or media is deleted.
ALTER TABLE products MODIFY COLUMN rating_average DECIMAL(3,2) NULL DEFAULT NULL;
UPDATE products SET rating_average = NULL, rating_count = 0, updated_at = updated_at;
