import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ProductReviewService } from "../services/product-review.service.js";
import { databaseClient } from "../utils/database.util.js";

function withTransactionStub(run) {
  const previous = databaseClient.withTransaction;
  databaseClient.withTransaction = async (callback) => callback({ transaction: true });
  return Promise.resolve().then(run).finally(() => { databaseClient.withTransaction = previous; });
}

test("a review is created only for an eligible purchased order line", async () => {
  const calls = [];
  const repository = {
    eligibility: async (detailId, customerId) => ({ orderDetailId: Number(detailId), customerId, eligible: true }),
    create: async (...args) => { calls.push(["create", ...args]); return 42; },
    insertMedia: async (...args) => calls.push(["media", ...args])
  };
  const service = new ProductReviewService(repository, {});
  await withTransactionStub(async () => {
    await service.create("customer-1", { orderDetailId: "18", rating: "5", comment: "Very good" }, []);
  });
  assert.equal(calls[0][1], "customer-1");
  assert.equal(calls[0][2], 18);
  assert.deepEqual(calls[0][3], { rating: 5, comment: "Very good", orderDetailId: 18 });
  assert.equal(calls[0][4].transaction, true);
  assert.equal(calls[1][1], 42);
});

test("a duplicate or unreceived order line cannot be reviewed", async () => {
  const service = new ProductReviewService({ eligibility: async () => ({ eligible: false, reviewId: 9 }) }, {});
  await assert.rejects(service.create(1, { orderDetailId: 12, rating: 4 }, []), (error) => error.code === "REVIEW_NOT_ELIGIBLE" && error.statusCode === 409);
});

test("rating validation accepts only integer scores from one through five", async () => {
  const service = new ProductReviewService({}, {});
  for (const rating of [0, 5.5, 6, "four"]) {
    await assert.rejects(service.create(1, { orderDetailId: 1, rating }, []), (error) => error.code === "INVALID_REVIEW_RATING");
  }
});

test("review migration enforces one review per order line and keeps media in its own table", async () => {
  const sql = await readFile(new URL("../../database/migrations/20261203_product_reviews.sql", import.meta.url), "utf8");
  assert.match(sql, /UNIQUE KEY uq_product_reviews_order_detail \(order_detail_id\)/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS product_review_media/);
  assert.match(sql, /ON DELETE CASCADE/);
  assert.match(sql, /rating_average = NULL, rating_count = 0/);
});
