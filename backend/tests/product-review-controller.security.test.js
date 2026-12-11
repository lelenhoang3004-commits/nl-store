import assert from "node:assert/strict";
import test from "node:test";
import { ProductReviewController } from "../controllers/product-review.controller.js";

function responseDouble() {
  let resolve;
  let reject;
  const completed = new Promise((done, fail) => { resolve = done; reject = fail; });
  const response = {
    headers: {},
    set(headers) { Object.assign(this.headers, headers); return this; },
    json(body) { resolve(body); return this; }
  };
  return { response, completed, reject };
}

test("customer product review reads never cache private capability URLs", async () => {
  const controller = new ProductReviewController({ listProduct: async () => ({ reviews: [{ media: [{ url: "/api/v1/media/private/opaque" }] }] }) });
  const { response, completed, reject } = responseDouble();
  controller.listProduct({ params: { productId: "5" }, query: {}, user: { id: 17, role: "CUSTOMER" } }, response, reject);
  await completed;
  assert.equal(response.headers["Cache-Control"], "private, no-store, max-age=0");
  assert.equal(response.headers.Vary, "Authorization, Cookie");
});

test("Admin product review reads never cache private capability URLs", async () => {
  const controller = new ProductReviewController({ adminList: async () => ({ reviews: [{ media: [{ url: "/api/v1/media/private/opaque" }] }] }) });
  const { response, completed, reject } = responseDouble();
  controller.adminList({ query: {} }, response, reject);
  await completed;
  assert.equal(response.headers["Cache-Control"], "private, no-store, max-age=0");
  assert.equal(response.headers.Vary, "Authorization, Cookie");
});
