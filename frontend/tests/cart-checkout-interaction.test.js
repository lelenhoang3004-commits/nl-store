import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let baseUrl = process.env.RESPONSIVE_BASE_URL?.replace(/\/$/, "") || "";
const apiBase = "https://nl-store.onrender.com/api/v1";
const product = {
  id: 11,
  name: "QA shirt",
  sku: "QA-11",
  price: 100000,
  salePrice: null,
  thumbnailUrl: "https://nl-store.pages.dev/assets/images/catalog/bbaef575e8c4949aee22-thumb.webp",
  imageUrl: "https://nl-store.pages.dev/assets/images/catalog/bbaef575e8c4949aee22-thumb.webp",
  stock: 5,
  variantCount: 0,
  categoryName: "QA"
};
const otherProduct = { ...product, id: 12, name: "QA jacket", sku: "QA-12" };
const selectedCart = {
  items: [{
    id: 21,
    productId: product.id,
    productName: product.name,
    productImageUrl: product.thumbnailUrl,
    sku: product.sku,
    unitPrice: product.price,
    quantity: 1,
    totalPrice: product.price,
    isSelected: true
  }],
  totalQuantity: 1,
  subtotal: product.price
};

let browser;
let frontendServer;
before(async () => {
  if (!baseUrl) {
    frontendServer = await startFrontendTestServer();
    baseUrl = frontendServer.baseUrl;
  }
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});
after(async () => {
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

test("add-to-cart responds optimistically, rolls back failures, and sends no cart reload", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const calls = [];
  let postCount = 0;
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      postCount += 1;
      if (postCount === 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ message: "Mock inventory failure" }) });
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
      payload = { data: { cart: selectedCart } };
    } else if (url.pathname.endsWith("/cart")) payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-product-card]").first().waitFor({ state: "visible" });
    await page.waitForTimeout(500);
    const initialCartReads = calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length;
    const actionCalls = () => calls.filter((call) => call.path.endsWith("/cart") || call.path.endsWith("/cart/items"));

    await page.locator("[data-add-to-cart]").first().click();
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "1");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "1");
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "0");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "0", "failed writes must rollback the optimistic badge");
    assert.equal(await page.locator(".toast-error").count(), 1, "backend failure should be shown as an error");
    assert.equal(await page.locator(".toast-success").count(), 0, "a failed write must not show a success toast");

    await page.evaluate(() => {
      window.__headerMutationTargets = [];
      new MutationObserver((records) => {
        for (const record of records) {
          const target = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
          window.__headerMutationTargets.push(Boolean(target?.closest?.("[data-cart-badge]")));
        }
      }).observe(document.querySelector("#customer-header"), { childList: true, subtree: true });
    });
    const timing = await page.evaluate(() => {
      const start = performance.now();
      document.querySelector("[data-add-to-cart]").click();
      return { elapsed: performance.now() - start, badge: document.querySelector("[data-cart-badge]")?.textContent };
    });
    const optimisticUiMs = timing.elapsed;
    assert.equal(timing.badge, "1");
    assert.ok(optimisticUiMs < 200, `optimistic UI took ${optimisticUiMs}ms`);
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".toast-success").count(), 0, "do not announce success before the server responds");
    assert.equal(await page.locator("[data-add-to-cart]").nth(1).isEnabled(), true, "other products remain usable while one add is pending");
    await page.waitForFunction(() => document.querySelector("[data-add-to-cart]")?.getAttribute("aria-busy") !== "true");

    const callsAfter = actionCalls();
    assert.equal(callsAfter.filter((call) => call.path.endsWith("/cart/items") && call.method === "POST").length, 2);
    assert.equal(callsAfter.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, initialCartReads);
    assert.ok((await page.evaluate(() => window.__headerMutationTargets)).every(Boolean), "only the cart badge should mutate inside the header");
  } finally {
    await context.close();
  }
});

test("Buy Now opens checkout before product verification completes and submits only after verification", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const calls = [];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products/11")) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      payload = { data: { product: { ...product, variants: [] } } };
    } else if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart")) payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-buy-now]").first().waitFor({ state: "visible" });
    await page.waitForTimeout(400);
    const beforeBuyNow = calls.length;
    const start = Date.now();
    await page.locator("[data-buy-now]").first().click();
    await page.locator("[data-checkout-form]").waitFor({ state: "visible" });
    const formVisibleMs = Date.now() - start;
    assert.ok(formVisibleMs < 300, `checkout form became visible in ${formVisibleMs}ms`);
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    const buyNowCalls = calls.slice(beforeBuyNow);
    assert.equal(buyNowCalls.filter((call) => call.path.endsWith("/products/11") && call.method === "GET").length, 1);
    assert.equal(buyNowCalls.filter((call) => call.path.endsWith("/cart/items") || (call.path.endsWith("/cart") && call.method === "GET")).length, 0);
    assert.equal(await page.locator("[name='customerName']").inputValue(), "QA shopper");
  } finally {
    await context.close();
  }
});

test("checkout form accepts input while cart verification runs and preserves it", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const calls = [];
  let cartReads = 0;
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart")) {
      cartReads += 1;
      if (cartReads === 3) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary QA cart failure" }) });
      }
      payload = { data: { cart: selectedCart } };
    } else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "1");
    await page.evaluate(() => { window.location.hash = "#cart"; });
    await page.locator("[data-cart-checkout]").waitFor({ state: "visible" });
    await page.locator("[data-cart-checkout]").click();
    await page.locator("[data-checkout-form]").waitFor({ state: "visible" });
    const nameInput = page.locator("[name='customerName']");
    await nameInput.fill("QA name typed during verification");
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.match(await page.locator("[data-cart-verification]").textContent(), /Đang xác minh/);
    await page.locator("[data-cart-retry]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.equal(await nameInput.inputValue(), "QA name typed during verification");
    await page.locator("[data-cart-retry]").click();
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    assert.equal(await nameInput.inputValue(), "QA name typed during verification");
    assert.match(await page.locator("[data-cart-verification]").textContent(), /đã được xác minh/);
    assert.equal(calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, 4);
  } finally {
    await context.close();
  }
});

test("checkout retries reuse the persisted idempotency key and clear it after success", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const checkoutKeys = [];
  let checkoutAttempts = 0;
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/cart/checkout") && request.method() === "POST") {
      checkoutAttempts += 1;
      checkoutKeys.push(request.headers()["idempotency-key"]);
      if (checkoutAttempts === 1) {
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary QA network failure" }) });
      }
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ data: { order: { id: 501, orderCode: "ORD-QA-501", grandTotal: 280000 }, payment: { status: "pending" }, paymentGuide: null, payment_guide: null } })
      });
    }
    let payload = {};
    if (url.pathname.endsWith("/cart")) payload = { data: { cart: selectedCart } };
    else if (url.pathname.endsWith("/products")) payload = { data: { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    await page.locator("[name='customerPhone']").fill("0900000000");
    await page.locator("[name='line1']").fill("QA address");
    const province = page.locator("[data-province-select]");
    await page.waitForFunction(() => document.querySelector("[data-province-select]")?.options.length > 1);
    await province.selectOption({ index: 1 });
    const ward = page.locator("[data-ward-select]");
    await page.waitForFunction(() => document.querySelector("[data-ward-select]")?.options.length > 1 && !document.querySelector("[data-ward-select]").disabled);
    await ward.selectOption({ index: 1 });
    await page.locator("input[name='paymentMethod'][value='cod']").check();

    await page.locator("[data-checkout-submit]").click();
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(checkoutAttempts, 1);
    assert.match(checkoutKeys[0] || "", /^[A-Za-z0-9._~-]{16,128}$/);

    await page.locator("[data-checkout-submit]").click();
    await page.locator("[data-order-success-modal]").waitFor({ state: "visible" });
    assert.equal(checkoutAttempts, 2);
    assert.equal(checkoutKeys[1], checkoutKeys[0]);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-idempotency-v1:999")), null);
  } finally {
    await context.close();
  }
});

test("logout or account sync clears pending private checkout data", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    sessionStorage.setItem("pending_checkout_intent", JSON.stringify({ version: 1, action: "BUY_NOW", productId: 11 }));
    sessionStorage.setItem("buy_now_checkout", JSON.stringify({ mode: "buy_now", items: [{ product_id: 11 }] }));
  });
  const page = await context.newPage();
  await page.route(`${apiBase}/**`, async (route) => {
    const url = new URL(route.request().url());
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart")) payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });
  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-product-card]").first().waitFor({ state: "visible" });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("fashion-customer-auth-changed", { detail: { reason: "logout" } })));
    const checkoutData = await page.evaluate(() => [
      sessionStorage.getItem("pending_checkout_intent"),
      sessionStorage.getItem("buy_now_checkout")
    ]);
    assert.deepEqual(checkoutData, [null, null]);
  } finally {
    await context.close();
  }
});
