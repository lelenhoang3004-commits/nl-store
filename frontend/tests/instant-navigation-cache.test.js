import assert from "node:assert/strict";
import { test } from "node:test";

function createStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

test("public product detail cache supports a bounded snapshot and rejects private requests", async () => {
  globalThis.localStorage = createStorage();
  globalThis.FASHION_API_ORIGIN = "https://api.test";
  const { getCachedPublicJson, getCachedPublicJsonSnapshot } = await import("../customer/assets/js/public-catalog-cache.js?test=detail-snapshot");
  const url = "https://api.test/api/v1/products/8";
  let requests = 0;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { product: { id: 8, name: "Public item" } } }) });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    requests += 1;
    return originalFetch(...args);
  };

  const first = await getCachedPublicJson(url, { fetchOptions: { credentials: "omit" } });
  assert.equal(first.data.product.id, 8);
  assert.equal(getCachedPublicJsonSnapshot(url, { maxStaleMs: 1000 }).data.data.product.name, "Public item");
  assert.equal(requests, 1);
  assert.equal(localStorage.length, 1);

  await getCachedPublicJson(url, { fetchOptions: { credentials: "include" } });
  assert.equal(requests, 2, "credentialed requests bypass the public cache");
  assert.equal(localStorage.length, 1);
});

test("successful admin product writes invalidate matching public product cache entries", async () => {
  globalThis.localStorage = createStorage();
  globalThis.FASHION_API_ORIGIN = "https://api.test";
  const key = "nl-public-json-v1:https://api.test/api/v1/products?view=card&page=1";
  localStorage.setItem(key, JSON.stringify({ version: 1, loadedAt: Date.now(), data: { data: { products: [] } } }));
  const { ProductService } = await import("../admin/services/product.service.js?test=cache-invalidation");
  const service = new ProductService();
  service.client = { patch: async () => ({ data: { product: { id: 8 } } }) };

  await service.updateStock(8, { stock: 2 });
  assert.equal(localStorage.getItem(key), null);
});

test("an aborted route read does not block a new request for the same public product", async () => {
  globalThis.localStorage = createStorage();
  globalThis.FASHION_API_ORIGIN = "https://api.test";
  const { getCachedPublicJson } = await import("../customer/assets/js/public-catalog-cache.js?test=aborted-route-read");
  const url = "https://api.test/api/v1/products/abort-9";
  const firstController = new AbortController();
  let requests = 0;
  globalThis.fetch = async (_url, { signal }) => {
    requests += 1;
    if (requests === 1) {
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    }
    return { ok: true, json: async () => ({ data: { product: { id: 9 } } }) };
  };

  const abandoned = getCachedPublicJson(url, { fetchOptions: { credentials: "omit", signal: firstController.signal } }).catch(() => null);
  firstController.abort();
  const fresh = await getCachedPublicJson(url, { fetchOptions: { credentials: "omit", signal: new AbortController().signal } });

  assert.equal(fresh.data.product.id, 9);
  assert.equal(requests, 2);
  await abandoned;
});
