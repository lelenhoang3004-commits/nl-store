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

const completedItem = (overrides = {}) => ({ orderDetailId: 18, orderStatus: "completed", canRate: true, canReview: true, eligible: true, reviewId: null, ...overrides });

test("a customer can submit a verified rating without a comment or media", async () => {
  const calls = [];
  const repository = {
    eligibility: async () => completedItem(),
    create: async (...args) => { calls.push(["create", ...args]); return 42; },
    insertMedia: async (...args) => calls.push(["media", ...args])
  };
  const service = new ProductReviewService(repository, {});
  await withTransactionStub(async () => service.rate("customer-1", { orderDetailId: "18", rating: "5" }));
  assert.equal(calls[0][1], "customer-1");
  assert.equal(calls[0][2], 18);
  assert.deepEqual(calls[0][3], { rating: 5, comment: null });
  assert.equal(calls[0][4].transaction, true);
});

test("a verified customer can submit a comment-only review with a nullable rating", async () => {
  const calls = [];
  const repository = {
    eligibility: async () => completedItem(),
    create: async (...args) => { calls.push(["create", ...args]); return 43; },
    insertMedia: async (...args) => calls.push(["media", ...args])
  };
  const service = new ProductReviewService(repository, {});
  await withTransactionStub(async () => service.review("customer-1", { orderDetailId: 18, comment: "Fits well" }));
  assert.deepEqual(calls[0][3], { rating: null, comment: "Fits well" });
});

test("media-only reviews are allowed but an empty comment submission is rejected", async () => {
  const file = { size: 20, mimetype: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff]) };
  const calls = [];
  const repository = { eligibility: async () => completedItem(), create: async (...args) => { calls.push(args); return 44; }, insertMedia: async (...args) => calls.push(args) };
  const uploader = { createReviewMediaPayload: async () => ({ mediaType: "image", url: "https://cdn.test/photo.webp", objectKey: "reviews/photo.webp", mimeType: "image/webp", sizeBytes: 12 }) };
  const service = new ProductReviewService(repository, uploader);
  await withTransactionStub(async () => service.review("customer-1", { orderDetailId: 18 }, [file]));
  assert.deepEqual(calls[0][2], { rating: null, comment: null });
  assert.equal(calls[1][1][0].objectKey, "reviews/photo.webp");
  await assert.rejects(service.review("customer-1", { orderDetailId: 18 }, []), (error) => error.code === "EMPTY_PRODUCT_REVIEW");
});

test("review media links are issued only to the review owner or Admin", async () => {
  const repository = {
    listProduct: async () => ({ reviews: [{ id: 1, customerId: 11, media: [{ objectKey: "private/reviews/11/11111111-1111-4111-8111-111111111111.webp", url: "private-media://private/reviews/11/11111111-1111-4111-8111-111111111111.webp" }] }] })
  };
  const uploader = { createPrivateMediaUrl: (key) => `/api/v1/media/private/capability/${key.includes("/11/") ? "owner" : "wrong"}` };
  const service = new ProductReviewService(repository, uploader);
  const hidden = await service.listProduct(2, {}, { id: 12, role: "CUSTOMER" });
  const shipper = await service.listProduct(2, {}, { id: 13, role: "SHIPPER" });
  const owner = await service.listProduct(2, {}, { id: 11, role: "CUSTOMER" });
  const admin = await service.listProduct(2, {}, { id: 99, role: "ADMIN" });
  const staffWithoutPermission = await service.listProduct(2, {}, { id: 98, role: "STAFF", permissions: [] });
  const staffWithPermission = await service.listProduct(2, {}, { id: 97, role: "STAFF", permissions: ["review:manage"] });
  assert.deepEqual(hidden.reviews[0].media, []);
  assert.deepEqual(shipper.reviews[0].media, []);
  assert.deepEqual(staffWithoutPermission.reviews[0].media, []);
  assert.equal(staffWithPermission.reviews[0].media.length, 1);
  assert.equal(owner.reviews[0].media[0].url, "/api/v1/media/private/capability/owner");
  assert.equal(admin.reviews[0].media.length, 1);
});

test("legacy review media remains available to its owner through a capability URL", async () => {
  const repository = {
    listProduct: async () => ({ reviews: [{ id: 2, customerId: 11, media: [
      { id: 1, url: "https://cdn.example.invalid/products/reviews/11111111-1111-4111-8111-111111111111.webp", objectKey: null }
    ] }] })
  };
  const uploader = {
    createLegacyPrivateMediaUrl: (url) => {
      if (!url.startsWith("https://cdn.example.invalid/")) throw new Error("Legacy origin rejected");
      return "/api/v1/media/private/legacy-capability";
    }
  };
  const service = new ProductReviewService(repository, uploader);
  const owner = await service.listProduct(2, {}, { id: 11, role: "CUSTOMER" });
  const other = await service.listProduct(2, {}, { id: 12, role: "CUSTOMER" });
  assert.equal(owner.reviews[0].media[0].url, "/api/v1/media/private/legacy-capability");
  assert.deepEqual(other.reviews[0].media, []);
});

test("a customer can add a rating to an existing comment without replacing the comment", async () => {
  const calls = [];
  const repository = {
    eligibility: async () => completedItem({ eligible: false, reviewId: 91, rating: null, comment: "Looks great" }),
    updateRating: async (...args) => calls.push(args)
  };
  const service = new ProductReviewService(repository, {});
  await withTransactionStub(async () => service.rate(7, { orderDetailId: 18, rating: 4 }));
  assert.equal(calls[0][0], 91);
  assert.equal(calls[0][2], 4);
  assert.equal(calls[0][3].transaction, true);
});

test("a customer can edit a rating without changing their review text", async () => {
  const calls = [];
  const repository = { getOwn: async () => ({ id: 91, rating: 4, comment: "Keep this" }), updateRating: async (...args) => calls.push(args) };
  const service = new ProductReviewService(repository, {});
  const result = await service.updateRating(7, 91, { rating: 2 });
  assert.equal(result.rating, 2);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 3), [91, 7, 2]);
});

test("a comment update with no rating leaves rating data untouched", async () => {
  const calls = [];
  const repository = { getOwn: async () => ({ id: 91, rating: 5, comment: "Old" }), media: async () => [], updateComment: async (...args) => calls.push(args) };
  const service = new ProductReviewService(repository, {});
  const result = await withTransactionStub(async () => service.updateComment(7, 91, { comment: "New text" }));
  assert.equal(result.comment, "New text");
  assert.deepEqual(calls[0].slice(0, 3), [91, 7, "New text"]);
});

test("deleting a written review preserves its independent star rating", async () => {
  const calls = [];
  const repository = { getOwn: async () => ({ id: 91, rating: 5 }), media: async () => [{ object_key: "review/photo.webp" }], deleteComment: async (...args) => calls.push(args) };
  const uploader = { deleteReviewMedia: async (key) => calls.push(["delete-media", key]) };
  const service = new ProductReviewService(repository, uploader);
  const result = await withTransactionStub(async () => service.deleteComment(7, 91));
  assert.equal(result.ratingPreserved, true);
  assert.equal(calls[0][0], 91);
  assert.equal(calls[1][1], "review/photo.webp");
});

test("an incomplete or foreign order line cannot receive a rating or comment", async () => {
  const service = new ProductReviewService({ eligibility: async () => completedItem({ orderStatus: "shipped", canRate: false, canReview: false }) }, {});
  await assert.rejects(service.rate(1, { orderDetailId: 12, rating: 4 }), (error) => error.code === "REVIEW_NOT_ELIGIBLE" && error.statusCode === 409);
  const missing = new ProductReviewService({ eligibility: async () => null }, {});
  await assert.rejects(missing.review(1, { orderDetailId: 12, comment: "Good" }), (error) => error.code === "REVIEW_ORDER_ITEM_NOT_FOUND" && error.statusCode === 404);
});

test("rating validation accepts only integer scores from one through five", async () => {
  const service = new ProductReviewService({}, {});
  for (const rating of [0, 5.5, 6, "four"]) await assert.rejects(service.rate(1, { orderDetailId: 1, rating }), (error) => error.code === "INVALID_REVIEW_RATING");
});

test("review split migration is additive and keeps prior rating visibility and all existing rows", async () => {
  const sql = await readFile(new URL("../../database/migrations/20261204_split_product_ratings_reviews.sql", import.meta.url), "utf8");
  assert.match(sql, /MODIFY COLUMN rating TINYINT UNSIGNED NULL/);
  assert.match(sql, /ADD COLUMN review_status ENUM\('published', 'hidden'\)/);
  assert.match(sql, /idx_product_reviews_product_review_status_created/);
  assert.match(sql, /idx_product_reviews_review_status_created/);
  assert.match(sql, /SET review_status = status/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM/i);
});
