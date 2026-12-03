-- Split the verified-purchase rating and written review lanes without replacing
-- or deleting any existing review rows or media.
-- Apply only after production migration approval and a current restorable backup.
-- This migration is intentionally one-time: inspect the schema before rerunning.

-- A review-only submission has no rating. Existing 1-5 ratings remain unchanged.
ALTER TABLE product_reviews
  MODIFY COLUMN rating TINYINT UNSIGNED NULL;

-- Keep the legacy status column as rating moderation. Give written reviews their
-- own moderation state, then preserve the prior visibility state for old rows.
ALTER TABLE product_reviews
  ADD COLUMN review_status ENUM('published', 'hidden') NOT NULL DEFAULT 'published' AFTER status;

-- Keep the customer and admin review lists index-backed as their visibility
-- filter moves from the shared legacy status to its own column.
ALTER TABLE product_reviews
  ADD KEY idx_product_reviews_product_review_status_created (product_id, review_status, created_at),
  ADD KEY idx_product_reviews_review_status_created (review_status, created_at);

UPDATE product_reviews
SET review_status = status;
