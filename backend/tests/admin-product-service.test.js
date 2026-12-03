import test from "node:test";
import assert from "node:assert/strict";
import { AdminProductService } from "../services/admin-product.service.js";

const service = new AdminProductService();

test("new admin products do not receive a fabricated rating", () => {
  const product = service.normalizePayload({ name: "QA product", sku: "QA-NEW", price: 100 });
  assert.equal(Object.hasOwn(product, "ratingAverage"), false);
  assert.equal(Object.hasOwn(product, "ratingCount"), false);
});

test("product editing cannot alter customer ratings or review totals", () => {
  const product = service.normalizePayload({ name: "Updated product", sku: "QA-OLD", price: 100, ratingAverage: 1, ratingCount: 999 }, {
    ratingAverage: 4.2,
    ratingCount: 7
  });
  assert.equal(Object.hasOwn(product, "ratingAverage"), false);
  assert.equal(Object.hasOwn(product, "ratingCount"), false);
});
