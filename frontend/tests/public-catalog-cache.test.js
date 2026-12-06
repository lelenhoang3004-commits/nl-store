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

function configureCacheEnvironment() {
  globalThis.localStorage = createStorage();
  globalThis.FASHION_API_ORIGIN = "https://api.test";
}

test("public catalog cache persists only public GET catalog data and serves a fresh hit", async () => {
  configureCacheEnvironment();
  const { getCachedPublicJson } = await import("../customer/assets/js/public-catalog-cache.js?test=fresh");
  const url = "https://api.test/api/v1/products?view=card&page=1";
  let requests = 0;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { products: [{ id: 1 }] } }) });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    requests += 1;
    return originalFetch(...args);
  };

  const first = await getCachedPublicJson(url, { ttlMs: 1000 });
  const second = await getCachedPublicJson(url, { ttlMs: 1000 });

  assert.equal(first.data.products[0].id, 1);
  assert.deepEqual(second, first);
  assert.equal(requests, 1);
  assert.equal([...Array(localStorage.length)].some((_, index) => localStorage.key(index).includes("products")), true);
});

test("published CMS GET data is cached to avoid duplicate public content requests", async () => {
  configureCacheEnvironment();
  const { getCachedPublicJson } = await import("../customer/assets/js/public-catalog-cache.js?test=cms");
  const url = "https://api.test/api/v1/cms";
  let requests = 0;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { items: [{ type: "footer", title: "N&L" }] } }) });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    requests += 1;
    return originalFetch(...args);
  };

  const first = await getCachedPublicJson(url, { ttlMs: 1000 });
  const second = await getCachedPublicJson(url, { ttlMs: 1000 });
  await getCachedPublicJson("https://api.test/api/v1/admin/cms", { ttlMs: 1000 });

  assert.deepEqual(second, first);
  assert.equal(requests, 2, "one public CMS request plus one uncached admin request");
  assert.equal(localStorage.length, 1);
  assert.equal(localStorage.key(0).includes("/api/v1/cms"), true);
});

test("stale catalog renders immediately and refreshes in the background", async () => {
  configureCacheEnvironment();
  const { getCachedPublicJson } = await import("../customer/assets/js/public-catalog-cache.js?test=stale");
  const url = "https://api.test/api/v1/products?view=card&page=2";
  const originalNow = Date.now;
  let now = 10_000;
  Date.now = () => now;
  let requestCount = 0;
  let finishRefresh;
  globalThis.fetch = async () => {
    requestCount += 1;
    if (requestCount === 1) return { ok: true, json: async () => ({ version: 1 }) };
    return new Promise((resolve) => { finishRefresh = resolve; });
  };

  try {
    const original = await getCachedPublicJson(url, { ttlMs: 100, maxStaleMs: 5000 });
    now += 500;
    let revalidated = null;
    const stale = await getCachedPublicJson(url, {
      ttlMs: 100,
      maxStaleMs: 5000,
      staleWhileRevalidate: true,
      onRevalidate: (value) => { revalidated = value; }
    });

    assert.deepEqual(stale, original);
    assert.equal(requestCount, 2);
    finishRefresh({ ok: true, json: async () => ({ version: 2 }) });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(revalidated, { version: 2 });
    assert.deepEqual(await getCachedPublicJson(url, { ttlMs: 100 }), { version: 2 });
  } finally {
    Date.now = originalNow;
  }
});

test("private endpoints and authenticated requests are never persisted", async () => {
  configureCacheEnvironment();
  const { getCachedPublicJson } = await import("../customer/assets/js/public-catalog-cache.js?test=private");
  const url = "https://api.test/api/v1/products?view=card&page=3";
  let requests = 0;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ request: ++requests }) });

  const options = { fetchOptions: { headers: { Authorization: "Bearer test" } } };
  await getCachedPublicJson(url, options);
  await getCachedPublicJson(url, options);
  assert.equal(requests, 2);
  assert.equal(localStorage.length, 0);
  await getCachedPublicJson("https://api.test/api/v1/users/profile", {});
  assert.equal(localStorage.length, 0);
});
