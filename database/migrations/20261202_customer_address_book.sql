-- Additive customer address book migration.
-- Production application requires explicit approval and a verified backup.
-- This migration only creates the new table and copies complete structured defaults;
-- it never alters users/orders or deletes existing data.
CREATE TABLE IF NOT EXISTS `customer_addresses` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `recipient_name` varchar(150) NOT NULL,
  `phone` varchar(20) NOT NULL,
  `email` varchar(150) NOT NULL,
  `label` varchar(16) NOT NULL DEFAULT 'home',
  `detail_address` varchar(500) NOT NULL,
  `province_code` varchar(32) NOT NULL,
  `province_name` varchar(150) NOT NULL,
  `ward_code` varchar(32) NOT NULL,
  `ward_name` varchar(150) NOT NULL,
  `country` varchar(60) NOT NULL DEFAULT 'Vietnam',
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  `default_user_id` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_customer_addresses_default_user` (`default_user_id`),
  KEY `idx_customer_addresses_user_updated` (`user_id`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Preserve complete structured addresses already stored on customer profiles.
-- Existing free-form or incomplete address_json values remain untouched.
INSERT INTO `customer_addresses` (
  `user_id`, `recipient_name`, `phone`, `email`, `label`, `detail_address`,
  `province_code`, `province_name`, `ward_code`, `ward_name`, `country`,
  `is_default`, `default_user_id`
)
SELECT
  u.`id`, u.`full_name`, u.`phone`, u.`email`, 'home',
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.detailAddress')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.detail_address')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.line1'))),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.provinceCode')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province_code'))),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.provinceName')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province_name')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province'))),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.wardCode')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward_code'))),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.wardName')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward_name')),
           JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward'))),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.country')), 'Vietnam'),
  1, u.`id`
FROM `users` u
WHERE u.`role` = 'CUSTOMER'
  AND u.`deleted_at` IS NULL
  AND NULLIF(TRIM(u.`full_name`), '') IS NOT NULL
  AND NULLIF(TRIM(u.`phone`), '') IS NOT NULL
  AND NULLIF(TRIM(u.`email`), '') IS NOT NULL
  AND NULLIF(TRIM(COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.detailAddress')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.detail_address')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.line1'))
  )), '') IS NOT NULL
  AND NULLIF(TRIM(COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.provinceCode')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province_code'))
  )), '') IS NOT NULL
  AND NULLIF(TRIM(COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.provinceName')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province_name')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.province'))
  )), '') IS NOT NULL
  AND NULLIF(TRIM(COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.wardCode')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward_code'))
  )), '') IS NOT NULL
  AND NULLIF(TRIM(COALESCE(
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.wardName')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward_name')),
    JSON_UNQUOTE(JSON_EXTRACT(u.`address_json`, '$.ward'))
  )), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM `customer_addresses` a WHERE a.`user_id` = u.`id`
  );
