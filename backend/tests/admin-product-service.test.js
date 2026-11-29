import test from "node:test";
import assert from "node:assert/strict";
import { AdminProductService } from "../services/admin-product.service.js";

const service = new AdminProductService();

test("new admin products use the database rating default when no rating is supplied", () => {
  const product = service.normalizePayload({ name: "QA product", sku: "QA-NEW", price: 100 });
  assert.equal(product.ratingAverage, 4.8);
  assert.equal(product.ratingCount, 0);
});

test("admin product updates preserve the existing rating when the form omits it", () => {
  const product = service.normalizePayload({ name: "Updated product", sku: "QA-OLD", price: 100 }, {
    ratingAverage: 4.2,
    ratingCount: 7
  });
  assert.equal(product.ratingAverage, 4.2);
  assert.equal(product.ratingCount, 7);
});

test("admin product payloads preserve an explicitly supplied zero rating", () => {
  const product = service.normalizePayload({ name: "Zero rating", sku: "QA-ZERO", price: 100, ratingAverage: 0 });
  assert.equal(product.ratingAverage, 0);
});
