-- Create a traceable child order for each completed product exchange.
-- Exchange child orders keep only the net amount payable; the original item value
-- is represented as an exchange credit in discount_total.

ALTER TABLE orders
  ADD COLUMN order_kind ENUM('sale', 'exchange') NOT NULL DEFAULT 'sale' AFTER order_code;

ALTER TABLE orders
  ADD COLUMN parent_order_id BIGINT UNSIGNED NULL AFTER order_kind;

ALTER TABLE orders
  ADD COLUMN exchange_return_request_id BIGINT UNSIGNED NULL AFTER parent_order_id;

ALTER TABLE orders
  ADD UNIQUE KEY uq_orders_exchange_return_request (exchange_return_request_id);

ALTER TABLE orders
  ADD KEY idx_orders_parent_order (parent_order_id);

ALTER TABLE orders
  ADD CONSTRAINT fk_orders_parent_order FOREIGN KEY (parent_order_id) REFERENCES orders(id) ON DELETE SET NULL;

ALTER TABLE orders
  ADD CONSTRAINT fk_orders_exchange_return_request FOREIGN KEY (exchange_return_request_id) REFERENCES return_requests(id) ON DELETE SET NULL;

ALTER TABLE return_requests
  ADD COLUMN exchange_order_id BIGINT UNSIGNED NULL AFTER order_id;

ALTER TABLE return_requests
  ADD UNIQUE KEY uq_return_requests_exchange_order (exchange_order_id);

ALTER TABLE return_requests
  ADD CONSTRAINT fk_return_requests_exchange_order FOREIGN KEY (exchange_order_id) REFERENCES orders(id) ON DELETE SET NULL;
