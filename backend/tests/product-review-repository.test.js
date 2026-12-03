import test from "node:test";
import assert from "node:assert/strict";
import { ProductReviewRepository } from "../repositories/product-review.repository.js";
import { databaseClient } from "../utils/database.util.js";

test("public review summary, distribution, filters, and media are mapped from published rows", async () => {
  const queries = [];
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes("AVG(rating) AS rating_average")) return [[{ review_count: 3, rating_average: "4.6667" }], []];
    if (sql.includes("GROUP BY rating")) return [[{ rating: 4, total: 2 }, { rating: 5, total: 1 }], []];
    if (sql.includes("COUNT(*) AS total FROM product_reviews r")) return [[{ total: 2 }], []];
    if (sql.includes("FROM product_reviews r JOIN users")) return [[{ id: 31, order_detail_id: 12, rating: 4, comment: "Fits well", created_at: new Date("2026-12-01T00:00:00Z"), customer_name: "Linh N.", avatar_url: null, size: "M", color: "Black", store_reply: "Thank you", store_reply_at: null, updated_at: null }], []];
    if (sql.includes("FROM product_review_media")) return [[{ id: 8, review_id: 31, media_type: "image", url: "https://cdn.example/review.webp", mime_type: "image/webp", size_bytes: 1200 }], []];
    throw new Error(`Unexpected SQL: ${sql}`);
  } });
  try {
    const result = await new ProductReviewRepository().listProduct(77, { page: "1", limit: "5", stars: "4", media: "image" });
    assert.deepEqual(result.summary, { ratingAverage: 4.67, reviewCount: 3, distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 } });
    assert.equal(result.reviews[0].orderDetailId, 12);
    assert.equal(result.reviews[0].media[0].type, "image");
    assert.equal(result.pagination.page, 1);
    assert.match(queries.find((query) => query.sql.includes("FROM product_reviews r JOIN users")).sql, /r\.rating = \?/);
    const reviewQuery = queries.find((query) => query.sql.includes("FROM product_reviews r JOIN users"));
    assert.match(reviewQuery.sql, /media_type = 'image'/);
    assert.match(reviewQuery.sql, /LIMIT 5 OFFSET 0/);
    assert.doesNotMatch(reviewQuery.sql, /LIMIT\s+\?/);
  } finally { databaseClient.getPool = original; }
});

test("public and admin review pagination use bounded TiDB-compatible LIMIT values", async () => {
  const queries = [];
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { queries.push({ sql, params }); return [[], []]; } });
  try {
    const repository = new ProductReviewRepository();
    await repository.listRecent(9);
    await repository.adminList({ page: 2, limit: 20 });
    const publicQuery = queries.find((query) => query.sql.includes("ORDER BY r.created_at DESC LIMIT 9"));
    const adminQuery = queries.find((query) => query.sql.includes("JOIN order_details od") && query.sql.includes("ORDER BY r.created_at DESC"));
    assert.ok(publicQuery);
    assert.ok(adminQuery);
    assert.match(adminQuery.sql, /LIMIT 20 OFFSET 20/);
    assert.doesNotMatch(`${publicQuery.sql} ${adminQuery.sql}`, /LIMIT\s+\?/);
  } finally { databaseClient.getPool = original; }
});

test("purchase eligibility query scopes to the customer and requires a completed order", async () => {
  let query;
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { query = { sql, params }; return [[{ order_detail_id: 55, order_id: 9, product_id: 2, product_name: "Coat", order_status: "completed", review_id: null }], []]; } });
  try {
    const item = await new ProductReviewRepository().eligibility(55, 7);
    assert.equal(item.eligible, true);
    assert.deepEqual(query.params, [55, 7]);
    assert.match(query.sql, /o\.customer_id = \?/);
    assert.match(query.sql, /o\.status AS order_status/);
  } finally { databaseClient.getPool = original; }
});

test("product eligibility list excludes non-completed orders", async () => {
  let query;
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { query = { sql, params }; return [[], []]; } });
  try {
    const items = await new ProductReviewRepository().eligibleForProduct(2, 7);
    assert.deepEqual(items, []);
    assert.deepEqual(query.params, [2, 7]);
    assert.match(query.sql, /o\.status = 'completed'/);
    assert.match(query.sql, /o\.customer_id = \?/);
  } finally { databaseClient.getPool = original; }
});
