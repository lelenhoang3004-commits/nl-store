import test from "node:test";
import assert from "node:assert/strict";
import { ProductReviewRepository } from "../repositories/product-review.repository.js";
import { databaseClient } from "../utils/database.util.js";

test("public rating summary counts real stars separately from comment-only reviews", async () => {
  const queries = [];
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => {
    queries.push({ sql, params });
    if (sql.includes("rating_count") && sql.includes("AVG(rating)")) return [[{ rating_count: 3, rating_average: "4.6667" }], []];
    if (sql.includes("GROUP BY rating")) return [[{ rating: 4, total: 2 }, { rating: 5, total: 1 }], []];
    if (sql.includes("review_status = 'published'") && sql.includes("COUNT(*) AS total")) return [[{ total: 4 }], []];
    if (sql.includes("COUNT(*) AS total FROM product_reviews r")) return [[{ total: 2 }], []];
    if (sql.includes("FROM product_reviews r JOIN users")) return [[{ id: 31, order_detail_id: 12, rating: null, comment: "Fits well", created_at: new Date("2026-12-01T00:00:00Z"), customer_name: "Linh N.", avatar_url: null, size: "M", color: "Black", review_status: "published" }], []];
    if (sql.includes("FROM product_review_media")) return [[{ id: 8, review_id: 31, media_type: "image", url: "https://cdn.example/review.webp", mime_type: "image/webp", size_bytes: 1200 }], []];
    throw new Error(`Unexpected SQL: ${sql}`);
  } });
  try {
    const result = await new ProductReviewRepository().listProduct(77, { page: "1", limit: "5", filter: "image" });
    assert.deepEqual(result.summary, { ratingAverage: 4.67, ratingCount: 3, reviewCount: 4, distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 } });
    assert.equal(result.reviews[0].rating, null);
    assert.equal(result.reviews[0].comment, "Fits well");
    assert.equal(result.reviews[0].media[0].type, "image");
    const reviewQuery = queries.find((query) => query.sql.includes("FROM product_reviews r JOIN users"));
    assert.match(reviewQuery.sql, /r\.review_status = 'published'/);
    assert.match(reviewQuery.sql, /media_type = 'image'/);
    assert.match(reviewQuery.sql, /LIMIT 5 OFFSET 0/);
    assert.doesNotMatch(reviewQuery.sql, /LIMIT\s+\?/);
    assert.match(queries.find((query) => query.sql.includes("AVG(rating)")).sql, /rating BETWEEN 1 AND 5/);
  } finally { databaseClient.getPool = original; }
});

test("public and admin review pagination use bounded TiDB-compatible LIMIT values", async () => {
  const queries = [];
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { queries.push({ sql, params }); return [[], []]; } });
  try {
    const repository = new ProductReviewRepository();
    await repository.listRecent(9);
    await repository.adminList({ page: 2, limit: 20, kind: "review" });
    const publicQuery = queries.find((query) => query.sql.includes("ORDER BY r.created_at DESC LIMIT 9"));
    const adminQuery = queries.find((query) => query.sql.includes("JOIN order_details od") && query.sql.includes("ORDER BY r.created_at DESC"));
    assert.ok(publicQuery);
    assert.ok(adminQuery);
    assert.match(adminQuery.sql, /LIMIT 20 OFFSET 20/);
    assert.match(adminQuery.sql, /r\.review_status/);
    assert.doesNotMatch(`${publicQuery.sql} ${adminQuery.sql}`, /LIMIT\s+\?/);
  } finally { databaseClient.getPool = original; }
});

test("purchase eligibility exposes separate rating and review actions only for the customer", async () => {
  let query;
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { query = { sql, params }; return [[{ order_detail_id: 55, order_id: 9, product_id: 2, product_name: "Coat", order_status: "completed", review_id: 22, rating: null, comment: "Nice", has_media: 0 }], []]; } });
  try {
    const item = await new ProductReviewRepository().eligibility(55, 7);
    assert.equal(item.canRate, true);
    assert.equal(item.canReview, true);
    assert.equal(item.hasRating, false);
    assert.equal(item.hasReview, true);
    assert.equal(item.reviewId, 22);
    assert.deepEqual(query.params, [55, 7]);
    assert.match(query.sql, /o\.customer_id = \?/);
    assert.match(query.sql, /o\.status AS order_status/);
  } finally { databaseClient.getPool = original; }
});

test("product eligibility only returns completed orders and reports comment-only lines", async () => {
  let query;
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { query = { sql, params }; return [[{ order_detail_id: 55, order_id: 9, product_id: 2, product_name: "Coat", order_status: "completed", review_id: 22, rating: null, comment: "Nice", has_media: 0 }], []]; } });
  try {
    const items = await new ProductReviewRepository().eligibleForProduct(2, 7);
    assert.equal(items[0].eligible, false);
    assert.equal(items[0].hasRating, false);
    assert.equal(items[0].hasReview, true);
    assert.deepEqual(query.params, [2, 7]);
    assert.match(query.sql, /o\.status = 'completed'/);
    assert.match(query.sql, /o\.customer_id = \?/);
  } finally { databaseClient.getPool = original; }
});

test("rating-only admin moderation and review-only moderation update independent columns", async () => {
  const queries = [];
  const original = databaseClient.getPool;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { queries.push({ sql, params }); return [{ affectedRows: 1 }, []]; } });
  try {
    const repository = new ProductReviewRepository();
    await repository.adminModerate(3, "hidden", "rating");
    await repository.adminModerate(4, "hidden", "review");
    assert.match(queries[0].sql, /SET status = \?/);
    assert.doesNotMatch(queries[0].sql, /review_status/);
    assert.match(queries[1].sql, /SET review_status = \?/);
    assert.doesNotMatch(queries[1].sql, /SET status =/);
  } finally { databaseClient.getPool = original; }
});
