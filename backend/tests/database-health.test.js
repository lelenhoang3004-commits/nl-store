import test from "node:test";
import assert from "node:assert/strict";
import { findMissingProductRatingColumns, findMissingSplitReviewColumns, findMissingRequiredTables, getRequiredSchemaTables } from "../utils/database.util.js";

test("schema health check reports missing business tables and clears present ones", () => {
  const missing = findMissingRequiredTables([{ table_name: "users" }, { table_name: "products" }]);

  assert.equal(missing.includes("users"), false);
  assert.equal(missing.includes("products"), false);
  assert.equal(missing.includes("orders"), true);
  assert.equal(missing.includes("customer_addresses"), true);
  assert.equal(missing.includes("checkout_idempotency"), false);
  assert.equal(missing.includes("payment_methods"), true);
  assert.equal(findMissingRequiredTables([], getRequiredSchemaTables(true)).includes("checkout_idempotency"), true);
});

test("review schema health requires the product rating cache to be nullable", () => {
  assert.deepEqual(findMissingProductRatingColumns([
    { column_name: "rating_average", is_nullable: "YES" },
    { column_name: "rating_count", is_nullable: "NO" }
  ]), []);
  assert.deepEqual(findMissingProductRatingColumns([
    { column_name: "rating_average", is_nullable: "NO" },
    { column_name: "rating_count", is_nullable: "NO" }
  ]), ["products.rating_average (must be nullable)"]);
});

test("review schema health requires a nullable rating and an independent review status", () => {
  assert.deepEqual(findMissingSplitReviewColumns([
    { column_name: "rating", is_nullable: "YES" },
    { column_name: "review_status", is_nullable: "NO" }
  ]), []);
  assert.deepEqual(findMissingSplitReviewColumns([
    { column_name: "rating", is_nullable: "NO" }
  ]), ["product_reviews.rating (must be nullable)", "product_reviews.review_status"]);
});

test("review schema health handles MySQL information_schema's uppercase metadata names", () => {
  assert.deepEqual(findMissingProductRatingColumns([
    { COLUMN_NAME: "rating_average", IS_NULLABLE: "YES" },
    { COLUMN_NAME: "rating_count", IS_NULLABLE: "NO" }
  ]), []);
  assert.deepEqual(findMissingSplitReviewColumns([
    { COLUMN_NAME: "rating", IS_NULLABLE: "YES" },
    { COLUMN_NAME: "review_status", IS_NULLABLE: "NO" }
  ]), []);
});
