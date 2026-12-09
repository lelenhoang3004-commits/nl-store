import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright";
import { VIETNAM_ADMINISTRATIVE_2025 } from "../assets/data/vietnam-administrative-2025.js";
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

async function fillCheckoutDetails(page, paymentMethod = "cod") {
  await page.locator("[name='customerPhone']").fill("0900000000");
  await page.locator("[name='line1']").fill("QA address");
  const province = page.locator("[data-province-select]");
  await page.waitForFunction(() => document.querySelector("[data-province-select]")?.options.length > 1);
  await province.selectOption({ index: 1 });
  const ward = page.locator("[data-ward-select]");
  await page.waitForFunction(() => document.querySelector("[data-ward-select]")?.options.length > 1 && !document.querySelector("[data-ward-select]").disabled);
  await ward.selectOption({ index: 1 });
  await page.locator(`input[name='paymentMethod'][value='${paymentMethod}']`).check();
}

function createCheckoutFixture(orderId, paymentMethod) {
  const orderCode = `ORD-QA-${orderId}`;
  const paymentGuide = paymentMethod === "bank_transfer"
    ? { provider: "BANK_PERSONAL_QR", status: "pending", orderId, orderCode, amount: 130000, transferContent: `NL ${orderCode}`, qrCodeUrl: "assets/images/payments/bank-personal-qr.png", bank: { bankName: "MB Bank", accountName: "QA ACCOUNT", accountNumber: "123456789" } }
    : paymentMethod === "momo"
      ? { provider: "MOMO_PERSONAL_QR", status: "pending", orderId, orderCode, amount: 130000, transferContent: orderCode, qrCodeUrl: "assets/images/payments/momo-personal-qr-crop.png", wallet: { providerName: "MoMo", accountName: "QA ACCOUNT", accountNumber: "0900000000" } }
      : null;
  const payment = { id: orderId + 100, orderId, orderCode, paymentTransactionId: orderId + 100, method: paymentMethod, paymentMethod, status: "pending", amount: 130000, currency: "VND", canRetry: false, paymentGuide };
  const order = {
    id: orderId,
    orderCode,
    customerId: 999,
    customerName: "QA shopper",
    customerEmail: "qa@example.invalid",
    customerPhone: "0900000000",
    shippingAddress: { detailAddress: "QA address", provinceName: "QA province", wardName: "QA ward", fullAddress: "QA address, QA ward, QA province" },
    status: "pending",
    paymentStatus: "unpaid",
    paymentMethod,
    subtotal: 100000,
    discountTotal: 0,
    shippingFee: 30000,
    taxTotal: 9091,
    grandTotal: 130000,
    paidAmount: 0,
    items: [{ productId: product.id, productName: product.name, productSku: product.sku, productImageUrl: product.thumbnailUrl, quantity: 1, unitPrice: 100000, totalPrice: 100000 }],
    history: [{ status: "pending" }],
    transactions: [payment]
  };
  return { order, payment, paymentGuide };
}

async function installCheckoutApiMocks(page, {
  orderId,
  paymentMethod = "cod",
  onOrderDetail = null,
  onOrderPayment = null,
  checkoutResponse = null,
  checkoutFailureStatus = null,
  recoveryResponse = null
}) {
  const fixture = createCheckoutFixture(orderId, paymentMethod);
  const calls = { checkoutPosts: 0, checkoutKeys: [], checkoutCsrfTokens: [], csrfGets: 0, detailGets: 0, paymentGets: 0, recoveryGets: 0, recoveryAttemptIds: [], recoveryVersions: [], orderWrites: 0 };
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const isCheckout = url.pathname.endsWith("/cart/checkout") && request.method() === "POST";
    if (isCheckout) {
      calls.checkoutPosts += 1;
      calls.checkoutKeys.push(request.headers()["idempotency-key"]);
      calls.checkoutCsrfTokens.push(request.headers()["x-csrf-token"]);
      calls.orderWrites += 1;
      if (checkoutFailureStatus) {
        if (checkoutFailureStatus === "abort") return route.abort("failed");
        return route.fulfill({ status: checkoutFailureStatus, contentType: "application/json", body: JSON.stringify({ message: "Mock checkout response was lost" }) });
      }
      if (typeof checkoutResponse === "function") return checkoutResponse(route, fixture, calls);
      const body = checkoutResponse || { data: { order: fixture.order, payment: fixture.payment, paymentGuide: fixture.paymentGuide, payment_guide: fixture.paymentGuide } };
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(body) });
    }

    if (request.method() !== "GET" && request.method() !== "HEAD") calls.orderWrites += 1;
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") {
      calls.csrfGets += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { csrfToken: "mock-csrf-token" } }) });
    }
    if (/\/orders\/my\/checkout-attempts\/[^/]+$/.test(url.pathname) && request.method() === "GET") {
      calls.recoveryGets += 1;
      calls.recoveryAttemptIds.push(decodeURIComponent(url.pathname.split("/").at(-1)));
      calls.recoveryVersions.push(url.searchParams.get("recoveryVersion"));
      const body = typeof recoveryResponse === "function" ? await recoveryResponse(route, fixture, calls) : recoveryResponse;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body || { data: { status: "not_found" } }) });
    }
    if (url.pathname.endsWith(`/orders/my/${orderId}/payment`) && request.method() === "GET") {
      calls.paymentGets += 1;
      if (onOrderPayment) return onOrderPayment(route, fixture, calls);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { payment: fixture.payment } }) });
    }
    if (url.pathname.endsWith(`/orders/my/${orderId}`) && request.method() === "GET") {
      calls.detailGets += 1;
      if (onOrderDetail) return onOrderDetail(route, fixture, calls);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { order: fixture.order } }) });
    }

    let payload = {};
    if (/\/products\/\d+$/.test(url.pathname)) payload = { data: { product: { ...product, variants: [] } } };
    else if (url.pathname.endsWith("/cart")) payload = { data: { cart: selectedCart } };
    else if (url.pathname.endsWith("/products")) payload = { data: { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });
  return { fixture, calls };
}

async function submitMockCheckout(page, paymentMethod) {
  await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
  await fillCheckoutDetails(page, paymentMethod);
  await page.locator("[data-checkout-submit]").click();
  await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
}

before(async () => {
  if (!baseUrl) {
    frontendServer = await startFrontendTestServer();
    baseUrl = frontendServer.baseUrl;
  }
  const selectedBrowser = process.env.UI_TEST_BROWSER;
  const useWebKit = selectedBrowser === "webkit";
  const useFirefox = selectedBrowser === "firefox";
  const engine = useWebKit ? webkit : useFirefox ? firefox : chromium;
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browser = await engine.launch({ headless: true, ...(!useWebKit && !useFirefox && executablePath ? { executablePath } : {}) });
});
after(async () => {
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

test("customer login keeps its label stable and exposes busy state without a spinner", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let releaseLogin;
  const loginGate = new Promise((resolve) => { releaseLogin = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/security/csrf-token")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/auth/login")) {
      await loginGate;
      return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, message: "Mock credentials rejected" }) });
    }
    const data = url.pathname.endsWith("/products")
      ? { products: [], pagination: { page: 1, totalPages: 0, total: 0 } }
      : url.pathname.endsWith("/categories") ? { categories: [] }
        : url.pathname.endsWith("/cart") ? { cart: { items: [], totalQuantity: 0, subtotal: 0 } }
          : url.pathname.endsWith("/wishlist") ? { wishlist: [], total: 0 }
            : url.pathname.endsWith("/notifications") ? { notifications: [], unreadCount: 0 } : {};
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => { window.location.hash = "#login"; });
    const loginButton = page.locator("[data-login-form] button[type='submit']");
    await loginButton.waitFor({ state: "visible" });
    const label = (await loginButton.textContent()).trim();
    await page.locator("[data-login-form] [name='email']").fill("shopper@example.invalid");
    await page.locator("[data-login-form] [name='password']").fill("MockPassword123!");
    const loginRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/auth/login") && request.method() === "POST");
    await loginButton.click();
    await loginRequest;
    assert.equal(await loginButton.isDisabled(), true);
    assert.equal(await loginButton.getAttribute("aria-busy"), "true");
    assert.equal((await loginButton.textContent()).trim(), label);
    assert.equal(await loginButton.locator(".customer-button-spinner").count(), 0);

    releaseLogin();
    await page.waitForFunction(() => !document.querySelector("[data-login-form] [data-auth-message]")?.hidden);
    assert.equal(await loginButton.isDisabled(), false);
    assert.equal(await loginButton.getAttribute("aria-busy"), null);
  } finally {
    releaseLogin();
    await context.close();
  }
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
  let releaseFirstAdd;
  const firstAddGate = new Promise((resolve) => { releaseFirstAdd = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      postCount += 1;
      if (postCount === 1) {
        await firstAddGate;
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

    const firstAddButton = page.locator("[data-add-to-cart]").first();
    await firstAddButton.click();
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "1");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "1");
    assert.equal((await firstAddButton.textContent()).trim(), "Thêm giỏ", "the card keeps its action label while the request is pending");
    assert.equal(await firstAddButton.isEnabled(), true, "the card stays interactive while the request is pending");
    assert.equal(await firstAddButton.getAttribute("aria-busy"), null);
    assert.equal(await firstAddButton.locator(".fa-spinner").count(), 0);
    await page.locator(".toast-success").waitFor({ state: "visible" });
    releaseFirstAdd();
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "0");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "0", "failed writes must rollback the optimistic badge");
    assert.equal(await page.locator(".toast-error").count(), 1, "backend failure should be shown as an error");
    await page.locator(".toast-success").waitFor({ state: "detached" });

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
    assert.equal((await page.locator("[data-add-to-cart]").first().textContent()).trim(), "Thêm giỏ");
    assert.equal(await page.locator("[data-add-to-cart]").first().isEnabled(), true);
    await page.locator(".toast-success").waitFor({ state: "visible" });
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".toast-success").count(), 1, "the add confirmation is immediate");
    assert.equal(await page.locator("[data-add-to-cart]").nth(1).isEnabled(), true, "other products remain usable while one add is pending");
    await page.locator(".toast-success").waitFor({ state: "visible" });
    assert.equal((await page.locator(".toast-success strong").textContent()).trim(), "Thành công");
    assert.equal((await page.locator(".toast-success p").textContent()).trim(), "Đã thêm sản phẩm vào giỏ hàng.");

    const callsAfter = actionCalls();
    assert.equal(callsAfter.filter((call) => call.path.endsWith("/cart/items") && call.method === "POST").length, 2);
    assert.equal(callsAfter.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, initialCartReads);
    assert.ok((await page.evaluate(() => window.__headerMutationTargets)).every(Boolean), "only the cart badge should mutate inside the header");
  } finally {
    await context.close();
  }
});

test("wishlist toggles immediately and rolls back only after a rejected write", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  let wishlistWrites = 0;
  let releaseWishlistFailure;
  const wishlistWriteGate = new Promise((resolve) => { releaseWishlistFailure = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/wishlist/11") && request.method() === "POST") {
      wishlistWrites += 1;
      await wishlistWriteGate;
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Mock wishlist failure" }) });
    }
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
    const wishlistButtons = page.locator("[data-wishlist-toggle='11']");
    const wishlistButton = wishlistButtons.first();
    await wishlistButton.waitFor({ state: "visible" });
    await page.waitForTimeout(300);
    await wishlistButton.click();

    assert.equal(await wishlistButton.evaluate((button) => button.classList.contains("is-active")), true, "the heart responds optimistically");
    assert.equal(await page.locator(".header-badge--wishlist").textContent(), "1", "the wishlist count updates with the click");
    assert.equal(wishlistWrites, 1);
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".toast-success").count(), 0, "the write is not reported successful before the backend responds");
    assert.equal(await wishlistButtons.first().isDisabled(), true, "same-product toggles are locked while the write is pending");
    assert.equal(await wishlistButtons.nth(1).isDisabled(), true, "duplicate cards for the product share the pending state");

    releaseWishlistFailure();
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(await wishlistButton.evaluate((button) => button.classList.contains("is-active")), false, "a rejected write rolls the visible state back");
    assert.equal(await page.locator(".header-badge--wishlist").count(), 0, "the optimistic count is rolled back");
    assert.equal(await page.locator(".toast-success").count(), 0);
  } finally {
    releaseWishlistFailure();
    await context.close();
  }
});

test("a late wishlist read cannot overwrite a confirmed optimistic toggle", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  let releaseWishlistRead;
  let wishlistReadStarted = false;
  const wishlistReadGate = new Promise((resolve) => { releaseWishlistRead = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/wishlist") && request.method() === "GET") {
      wishlistReadStarted = true;
      await wishlistReadGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { wishlist: [], total: 0 } }) });
    }
    if (url.pathname.endsWith("/wishlist/11") && request.method() === "POST") {
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: {} }) });
    }
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart")) payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const wishlistButtons = page.locator("[data-wishlist-toggle='11']");
    await wishlistButtons.first().waitFor({ state: "visible" });
    await page.waitForFunction(() => window.location.hash === "" || window.location.hash === "#home");
    assert.equal(wishlistReadStarted, true, "a background wishlist read is still pending");
    await wishlistButtons.first().click();
    await page.locator(".toast-success").waitFor({ state: "visible" });
    assert.equal(await wishlistButtons.first().evaluate((button) => button.classList.contains("is-active")), true);

    releaseWishlistRead();
    await page.waitForTimeout(150);
    assert.equal(await wishlistButtons.first().evaluate((button) => button.classList.contains("is-active")), true, "the stale empty response is ignored");
    assert.equal(await page.locator(".header-badge--wishlist").textContent(), "1");
  } finally {
    releaseWishlistRead();
    await context.close();
  }
});

test("variant cards route to selection without POST and add only after size and color are selected", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const variantProduct = { ...product, id: 41, name: "Variant QA item", variantCount: 4, hasVariants: true, stock: 5 };
  const variants = [
    { id: 4101, productId: 41, sku: "QA-41-M-BLK", size: "M", color: "Đen", colorCode: "#111111", stock: 3, status: "active", price: 100000, salePrice: null },
    { id: 4102, productId: 41, sku: "QA-41-L-BLK", size: "L", color: "Đen", colorCode: "#111111", stock: 2, status: "active", price: 100000, salePrice: null }
  ];
  variants.push(
    { ...variants[0], id: 4103, sku: "QA-41-XL-BLK", size: "XL", stock: 1 },
    { ...variants[0], id: 4104, sku: "QA-41-S-BLK", size: "S", stock: 4 }
  );
  const calls = [];
  const cartWrites = [];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products/41")) {
      payload = { data: { product: { ...variantProduct, variants } } };
    } else if (url.pathname.endsWith("/products")) {
      payload = { data: { products: [variantProduct], pagination: { page: 1, totalPages: 1, totalItems: 1 } } };
    } else if (url.pathname.endsWith("/categories")) {
      payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } };
    } else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      cartWrites.push(body);
      payload = { data: { cart: { items: [{ id: 1, productId: 41, productName: variantProduct.name, quantity: 1, unitPrice: 100000, totalPrice: 100000, isSelected: true }], totalQuantity: 1, subtotal: 100000 } } };
    } else if (url.pathname.endsWith("/cart")) {
      payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    } else if (url.pathname.endsWith("/wishlist")) {
      payload = { data: { wishlist: [], total: 0 } };
    } else if (url.pathname.endsWith("/notifications")) {
      payload = { data: { notifications: [], unreadCount: 0 } };
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-product-card]").first().waitFor({ state: "visible" });
    await page.locator("[data-add-to-cart]").first().click();
    await page.locator("[data-product-detail]").waitFor({ state: "visible" });
    await page.locator("[data-variant-color]").waitFor({ state: "visible" });
    await page.locator("[data-variant-sizes]").waitFor({ state: "visible" });

    assert.match(page.url(), /#product-detail\/41$/);
    assert.equal((await page.locator(".toast-error p").filter({ hasText: "Vui lòng chọn size/màu sắc sản phẩm." }).textContent()).trim(), "Vui lòng chọn size/màu sắc sản phẩm.");
    assert.equal(await page.locator(".toast-error p").filter({ hasText: "Vui lòng chọn size/màu sắc sản phẩm." }).count(), 1);
    assert.equal(await page.locator("[data-variant-colors]").locator("..").evaluate((element) => element.classList.contains("is-selection-highlighted")), true);
    await page.waitForFunction(() => {
      const group = document.querySelector("[data-variant-colors]")?.closest(".product-detail-option-group");
      if (!group) return false;
      const rect = group.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    assert.equal(cartWrites.length, 0, "a card click with variants must not POST to the cart");

    await page.locator("[data-product-detail-add-to-cart]").click();
    assert.equal(cartWrites.length, 0, "incomplete selection must not POST to the cart");
    await page.locator("[data-variant-color]").first().click();
    assert.equal(cartWrites.length, 0, "choosing only a color must not POST to the cart");
    assert.deepEqual(await page.locator("[data-variant-size]").allTextContents(), ["S", "M", "L", "XL"]);
    await page.locator('[data-variant-size="M"]').click();
    const cartReadsBeforeAdd = calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length;
    await page.locator("[data-product-detail-add-to-cart]").click();
    await page.locator(".toast-success p").filter({ hasText: "Đã thêm sản phẩm vào giỏ hàng." }).waitFor({ state: "visible" });

    assert.equal(cartWrites.length, 1);
    assert.deepEqual({ variantId: cartWrites[0].variantId, size: cartWrites[0].size, color: cartWrites[0].color }, { variantId: 4101, size: "M", color: "Đen" });
    assert.equal(calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, cartReadsBeforeAdd, "successful POST response should update the cart without an extra GET");
    assert.equal((await page.locator("[data-product-detail-add-to-cart]").textContent()).trim(), "Thêm vào giỏ");
  } finally {
    await context.close();
  }
});

test("concurrent add responses cannot let an older cart snapshot overwrite a newer one", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const firstProduct = { ...product, id: 51, name: "Concurrent QA item one" };
  const secondProduct = { ...product, id: 52, name: "Concurrent QA item two" };
  let completedPosts = 0;
  let resolvePosts;
  const bothPostsCompleted = new Promise((resolve) => { resolvePosts = resolve; });
  const calls = [];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products")) {
      payload = { data: { products: [firstProduct, secondProduct], pagination: { page: 1, totalPages: 1, totalItems: 2 } } };
    } else if (url.pathname.endsWith("/categories")) {
      payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } };
    } else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      const newerSnapshot = Number(body.productId ?? body.product_id) === secondProduct.id;
      await new Promise((resolve) => setTimeout(resolve, newerSnapshot ? 100 : 350));
      payload = newerSnapshot
        ? { data: { cart: { items: [{ id: 1, productId: 51, quantity: 1 }, { id: 2, productId: 52, quantity: 1 }], totalQuantity: 2, subtotal: 200000 } } }
        : { data: { cart: { items: [{ id: 1, productId: 51, quantity: 1 }], totalQuantity: 1, subtotal: 100000 } } };
      completedPosts += 1;
      if (completedPosts === 2) resolvePosts();
    } else if (url.pathname.endsWith("/cart")) {
      payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    } else if (url.pathname.endsWith("/wishlist")) {
      payload = { data: { wishlist: [], total: 0 } };
    } else if (url.pathname.endsWith("/notifications")) {
      payload = { data: { notifications: [], unreadCount: 0 } };
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-product-card]").nth(1).waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "0");
    const cartReadsBeforeAdd = calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length;

    await page.locator("[data-add-to-cart]").nth(0).click();
    await page.locator("[data-add-to-cart]").nth(1).click();
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "2");
    await bothPostsCompleted;
    await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "2");

    const cachedCart = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart();
    });
    assert.equal(cachedCart.totalQuantity, 2, "a late stale POST response must not replace the newer cached cart");
    assert.equal(calls.filter((call) => call.path.endsWith("/cart/items") && call.method === "POST").length, 2);
    assert.equal(calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, cartReadsBeforeAdd, "confirmed POST cart snapshots should not trigger an extra GET");
    assert.equal(await page.locator(".toast-success").count(), 1, "matching concurrent successes should not duplicate the toast");
  } finally {
    await context.close();
  }
});

test("a late initial cart read cannot overwrite a confirmed add-to-cart response", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  let initialCartReadFinished = false;
  let releaseInitialCartRead;
  const initialCartReadGate = new Promise((resolve) => { releaseInitialCartRead = resolve; });
  let resolveInitialCartRead;
  const initialCartRead = new Promise((resolve) => { resolveInitialCartRead = resolve; });
  const addedCart = { items: [{ id: 31, productId: product.id, quantity: 1 }], totalQuantity: 1, subtotal: product.price };
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product], pagination: { page: 1, totalPages: 1, totalItems: 1 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } };
    else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") payload = { data: { cart: addedCart } };
    else if (url.pathname.endsWith("/cart") && request.method() === "GET") {
      await initialCartReadGate;
      initialCartReadFinished = true;
      resolveInitialCartRead();
      payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    } else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    const firstCartRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/cart") && request.method() === "GET");
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await firstCartRequest;
    await page.locator("[data-product-card]").first().waitFor({ state: "visible" });
    assert.equal(initialCartReadFinished, false, "the first cart read is still pending before the customer adds an item");

    await page.locator("[data-add-to-cart]").first().click();
    await page.locator(".toast-success p").filter({ hasText: "Đã thêm sản phẩm vào giỏ hàng." }).waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "1");
    assert.equal(initialCartReadFinished, false, "the add is confirmed before the initial GET returns");

    releaseInitialCartRead();
    await initialCartRead;
    const cachedCart = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart();
    });
    assert.equal(initialCartReadFinished, true, "the original GET eventually returns its stale empty snapshot");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "1", "a late empty GET must not roll back the confirmed badge");
    assert.equal(cachedCart.totalQuantity, 1, "the confirmed POST cart remains cached after the late GET");
  } finally {
    await context.close();
  }
});

test("invalid one-dimension variants and sold-out variants never send a cart POST", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const invalidProducts = [
    { ...product, id: 61, name: "Size only invalid", stock: 4, variants: [{ id: 6101, sku: "QA-61-M", size: "M", color: null, stock: 4, status: "active" }] },
    { ...product, id: 62, name: "Color only invalid", stock: 4, variants: [{ id: 6201, sku: "QA-62-BLK", size: null, color: "Đen", stock: 4, status: "active" }] },
    { ...product, id: 63, name: "Malformed variant", stock: 4, variants: [{ sku: "QA-63", size: "M", color: "Đen", stock: 4, status: "active" }] },
    { ...product, id: 64, name: "Sold out variant", stock: 0, variants: [{ id: 6401, sku: "QA-64-M-BLK", size: "M", color: "Đen", stock: 0, status: "active" }] }
  ];
  const posts = [];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    const productMatch = url.pathname.match(/\/products\/(\d+)$/);
    let payload = {};
    if (productMatch) {
      const detail = invalidProducts.find((item) => item.id === Number(productMatch[1]));
      payload = { data: { product: detail } };
    } else if (url.pathname.endsWith("/products")) {
      payload = { data: { products: invalidProducts.map(({ variants: productVariants, ...item }) => ({ ...item, variantCount: productVariants.length, hasVariants: true })), pagination: { page: 1, totalPages: 1, totalItems: invalidProducts.length } } };
    } else if (url.pathname.endsWith("/categories")) {
      payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } };
    } else if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      posts.push(JSON.parse(request.postData() || "{}"));
      payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    } else if (url.pathname.endsWith("/cart")) {
      payload = { data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } };
    } else if (url.pathname.endsWith("/wishlist")) {
      payload = { data: { wishlist: [], total: 0 } };
    } else if (url.pathname.endsWith("/notifications")) {
      payload = { data: { notifications: [], unreadCount: 0 } };
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    for (const item of invalidProducts) {
      await page.goto(`${baseUrl}/customer/#product-detail/${item.id}`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-product-detail] h1").filter({ hasText: item.name }).waitFor({ state: "visible" });
      await page.locator("[data-product-detail-add-to-cart]").waitFor({ state: "attached" });
      assert.equal(await page.locator("[data-product-detail-add-to-cart]").isDisabled(), true, `${item.name} must not be addable`);
      assert.equal(posts.length, 0, "invalid or sold-out variant data must not reach the cart API");
    }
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
  let productVerificationFinished = false;
  let releaseProductVerification;
  const productVerificationGate = new Promise((resolve) => { releaseProductVerification = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products/11")) {
      await productVerificationGate;
      productVerificationFinished = true;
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
    const productRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/products/11") && request.method() === "GET");
    await page.locator("[data-buy-now]").first().click();
    await page.locator("[data-checkout-form]").waitFor({ state: "visible" });
    await productRequest;
    assert.equal(productVerificationFinished, false, "checkout should render before product verification finishes");
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.equal(await page.locator("[data-buy-now-verification]").isVisible(), false, "verification should not add a visible wait message");
    assert.equal(await page.locator("[data-checkout-form]").getAttribute("aria-busy"), "true");
    assert.equal(await page.locator("[data-checkout-submit]").getAttribute("aria-busy"), "true");
    releaseProductVerification();
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    assert.equal(await page.locator("[data-buy-now-verification]").count(), 0, "successful Buy Now verification should not leave a redundant status line");
    assert.equal(await page.locator("[data-checkout-form]").getAttribute("aria-busy"), null);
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
  let releaseCartVerificationFailure;
  const cartVerificationFailure = new Promise((resolve) => { releaseCartVerificationFailure = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    calls.push({ path: url.pathname, method: request.method() });
    let payload = {};
    if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/cart")) {
      cartReads += 1;
      if (cartReads === 2) {
        await cartVerificationFailure;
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
    assert.equal(await page.locator("[data-cart-verification]").isVisible(), false, "cart validation should not show a wait line under the order button");
    assert.equal(await page.locator("[data-checkout-form]").getAttribute("aria-busy"), "true");
    releaseCartVerificationFailure();
    await page.locator("[data-cart-retry]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.equal(await page.locator("[data-cart-verification]").isVisible(), true, "only a failure should show retry guidance");
    assert.equal(await nameInput.inputValue(), "QA name typed during verification");
    await page.locator("[data-cart-retry]").click();
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    assert.equal(await nameInput.inputValue(), "QA name typed during verification");
    assert.equal(await page.locator("[data-cart-verification]").count(), 0, "successful verification should not leave a redundant status line");
    assert.equal(calls.filter((call) => call.path.endsWith("/cart") && call.method === "GET").length, 3);
  } finally {
    releaseCartVerificationFailure();
    await context.close();
  }
});

test("ambiguous checkout responses recover the exact COD and QR order without a second POST", async () => {
  for (const scenario of [
    { orderId: 501, paymentMethod: "cod", checkoutFailureStatus: "abort", viewport: { width: 1366, height: 900 } },
    { orderId: 502, paymentMethod: "bank_transfer", viewport: { width: 390, height: 844 } },
    { orderId: 503, paymentMethod: "momo", viewport: { width: 390, height: 844 } }
  ]) {
    const context = await browser.newContext({ viewport: scenario.viewport });
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "qa-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__checkoutRecoveryTiming = {};
      document.addEventListener("click", (event) => {
        if (event.target.closest?.("[data-checkout-submit]")) window.__checkoutRecoveryTiming.clickAt = performance.now();
      }, true);
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const url = String(args[0] || "");
        const isCheckout = url.includes("/cart/checkout");
        const isRecovery = url.includes("/orders/my/checkout-attempts/");
        if (isCheckout) window.__checkoutRecoveryTiming.postAt = performance.now();
        if (isRecovery) window.__checkoutRecoveryTiming.recoveryAt = performance.now();
        const response = await originalFetch(...args);
        if (isRecovery) window.__checkoutRecoveryTiming.recoveryResponseAt = performance.now();
        return response;
      };
      new MutationObserver(() => {
        const modal = document.querySelector('[data-order-success-modal][data-modal-state="success"]');
        if (modal && window.__checkoutRecoveryTiming.modalAt == null) window.__checkoutRecoveryTiming.modalAt = performance.now();
      }).observe(document, { childList: true, subtree: true });
    });
    const { fixture, calls } = await installCheckoutApiMocks(page, {
      ...scenario,
      checkoutFailureStatus: scenario.checkoutFailureStatus || 503,
      recoveryResponse: (_route, orderFixture) => ({
        data: {
          status: "confirmed",
          order: orderFixture.order,
          payment: orderFixture.payment,
          paymentGuide: orderFixture.paymentGuide,
          payment_guide: orderFixture.paymentGuide
        }
      })
    });

    try {
      await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
      await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
      await fillCheckoutDetails(page, scenario.paymentMethod);
      await page.locator("[data-checkout-submit]").click();
      await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });

      assert.equal(calls.checkoutPosts, 1);
      assert.equal(calls.recoveryGets, 1);
      assert.equal(calls.recoveryAttemptIds[0], calls.checkoutKeys[0], "recovery must use the exact key from the POST");
      const timing = await page.evaluate(() => window.__checkoutRecoveryTiming);
      assert.ok(timing.postAt - timing.clickAt < 100, "the checkout request starts immediately after the click");
      assert.ok(timing.modalAt - timing.recoveryResponseAt < 100, "confirmed recovery opens the result modal without an extra delay");
      assert.equal(await page.locator('[data-order-success-modal][data-modal-state="unknown"]').count(), 0);
      assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
      assert.equal(await page.locator("[data-checkout-submit-status]").isVisible(), false);
      assert.equal(await page.locator("[data-checkout-confirm-no-order]").count(), 0);
      assert.equal(await page.locator("[data-checkout-review-orders]").count(), 0);
      if (scenario.paymentMethod === "cod") {
        assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 0);
      } else {
        assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 1);
        assert.match(await page.locator("[data-order-success-modal]").textContent(), /Chờ thanh toán/);
      }
      assert.match(await page.locator("[data-order-success-modal]").textContent(), new RegExp(fixture.order.orderCode));
      await page.locator("[data-payment-modal-close]").click();
      await page.waitForFunction((id) => window.location.hash === `#orders/${id}`, scenario.orderId);
      assert.equal(calls.checkoutPosts, 1, "recovering an order never retries the checkout POST");
    } finally {
      await context.close();
    }
  }
});

test("a persisted in-flight checkout is recovered after refresh without resending the order", async () => {
  const attemptId = "12345678-1234-4234-8234-123456789012";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((key) => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-idempotency-v1:999", key);
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "in_flight", attemptId: key, recoveryVersion: 2, updatedAt: Date.now() }));
  }, attemptId);
  const page = await context.newPage();
  const { fixture, calls } = await installCheckoutApiMocks(page, {
    orderId: 504,
    paymentMethod: "momo",
    recoveryResponse: (_route, orderFixture) => ({ data: { status: "confirmed", ...orderFixture } })
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
    assert.equal(calls.checkoutPosts, 0, "refresh recovery uses GET and never resends checkout");
    assert.equal(calls.recoveryGets, 1);
    assert.equal(calls.recoveryAttemptIds[0], attemptId);
    assert.match(await page.locator("[data-order-success-modal]").textContent(), new RegExp(fixture.order.orderCode));
    assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 1);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-attempt-v1:999")), null);
  } finally {
    await context.close();
  }
});

test("legacy checkout recovery uses its stored key but stays locked without server proof", async () => {
  const attemptId = "12345678-1234-4234-8234-123456789012";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-idempotency-v1:999", "12345678-1234-4234-8234-123456789012");
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "unknown", updatedAt: Date.now() }));
  });
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, { orderId: 506, paymentMethod: "cod" });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-checkout-submit-status]").count(), 0);
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("nl-checkout-attempt-v1:999"))).recoveryVersion, 1);
    assert.equal(calls.checkoutPosts, 0);
    assert.equal(calls.recoveryGets, 5);
    assert.deepEqual(calls.recoveryAttemptIds, Array(5).fill(attemptId));
  } finally {
    await context.close();
  }
});

test("legacy checkout unlocks only after backend proves retrying the exact key is safe", async () => {
  const attemptId = "12345678-1234-4234-8234-123456789012";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((key) => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-idempotency-v1:999", key);
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "unknown", attemptId: key, recoveryVersion: 1, updatedAt: Date.now() }));
  }, attemptId);
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, {
    orderId: 509,
    paymentMethod: "cod",
    recoveryResponse: { data: { status: "retryable" } }
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    const submitButton = page.locator("[data-checkout-submit]");
    await submitButton.waitFor({ state: "visible" });
    await page.waitForFunction(() => {
      const attempt = JSON.parse(localStorage.getItem("nl-checkout-attempt-v1:999") || "null");
      return attempt?.recoveryVersion === 2 && document.querySelector("[data-checkout-submit]")?.disabled === false;
    });
    assert.equal(calls.recoveryGets, 1, "an authoritative retryable result ends recovery polling");
    assert.deepEqual(calls.recoveryVersions, ["1"]);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-idempotency-v1:999")), attemptId, "the old exact key is retained for the safe retry");

    await fillCheckoutDetails(page, "cod");
    assert.equal(await submitButton.isEnabled(), true, "the backend-approved legacy attempt must not relock before the click");
    const checkoutRequest = page.waitForRequest((request) => request.url().includes("/cart/checkout") && request.method() === "POST");
    await submitButton.click();
    const postedRequest = await checkoutRequest;
    assert.equal(postedRequest.headers()["idempotency-key"], attemptId);
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
    assert.equal(calls.checkoutPosts, 1);
    assert.deepEqual(calls.checkoutKeys, [attemptId]);
  } finally {
    await context.close();
  }
});

test("a legacy Buy Now checkout gets its own key while preserving an unresolved account attempt", async () => {
  const oldAttemptId = "12345678-1234-4234-8234-123456789012";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ key, item }) => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-idempotency-v1:999", key);
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "unknown", attemptId: key, recoveryVersion: 1, updatedAt: Date.now() }));
    sessionStorage.setItem("buy_now_checkout", JSON.stringify({ mode: "buy_now", items: [item], created_at: Date.now() - 60000 }));
  }, {
    key: oldAttemptId,
    item: {
      product_id: product.id,
      product_name: product.name,
      product_sku: product.sku,
      quantity: 1,
      unit_price: product.price,
      product_image_url: product.thumbnailUrl
    }
  });
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, { orderId: 516, paymentMethod: "cod" });

  try {
    await page.goto(`${baseUrl}/customer/#checkout?mode=buy-now`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    assert.equal(calls.recoveryGets, 0, "a new intent must not probe an unrelated unidentifiable account-wide attempt");

    await fillCheckoutDetails(page, "cod");
    await page.locator("[data-checkout-submit]").click();
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });

    assert.equal(calls.checkoutPosts, 1);
    assert.deepEqual(calls.checkoutCsrfTokens, ["mock-csrf-token"], "unsafe checkout requests include the server-issued CSRF token");
    assert.notEqual(calls.checkoutKeys[0], oldAttemptId, "the new intent uses a new idempotency key");
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-idempotency-v1:999")), oldAttemptId);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("nl-checkout-attempt-v1:999"))).attemptId, oldAttemptId);
  } finally {
    await context.close();
  }
});

test("unidentifiable legacy checkout reports a toast without a fixed warning area", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "unknown", updatedAt: Date.now() }));
  });
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, { orderId: 507, paymentMethod: "cod" });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-checkout-submit]").isDisabled(), true);
    assert.equal(await page.locator("[data-checkout-submit-status]").count(), 0);
    assert.equal(calls.recoveryGets, 0, "the old attempt has no identifier the server can check");
    assert.equal(calls.checkoutPosts, 0);
  } finally {
    await context.close();
  }
});

test("legacy checkout recovery restores only the order returned for its stored key", async () => {
  const attemptId = "12345678-1234-4234-8234-123456789012";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    localStorage.setItem("nl-checkout-idempotency-v1:999", "12345678-1234-4234-8234-123456789012");
    localStorage.setItem("nl-checkout-attempt-v1:999", JSON.stringify({ status: "unknown", updatedAt: Date.now() }));
  });
  const page = await context.newPage();
  const { fixture, calls } = await installCheckoutApiMocks(page, {
    orderId: 508,
    paymentMethod: "cod",
    recoveryResponse: (_route, orderFixture) => ({ data: { status: "confirmed", ...orderFixture } })
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    const modal = page.locator('[data-order-success-modal][data-modal-state="success"]');
    await modal.waitFor({ state: "visible" });
    assert.equal(await modal.getAttribute("data-order-id"), String(fixture.order.id));
    assert.equal(calls.checkoutPosts, 0);
    assert.equal(calls.recoveryGets, 1);
    assert.equal(calls.recoveryAttemptIds[0], attemptId);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-attempt-v1:999")), null);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-idempotency-v1:999")), null);
  } finally {
    await context.close();
  }
});

test("another tab automatically recovers the same in-flight checkout attempt", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    window.__qaCheckoutStorageEvents = [];
    window.addEventListener("storage", (event) => {
      if (!event.key?.includes("checkout")) return;
      let value = null;
      try { value = JSON.parse(event.newValue || event.oldValue || "null"); } catch {}
      let sessionIntent = null;
      try { sessionIntent = JSON.parse(sessionStorage.getItem("cart_checkout_intent") || "null")?.checkoutIntentId || null; } catch {}
      window.__qaCheckoutStorageEvents.push({ key: event.key, status: value?.status || null, attemptId: value?.attemptId || null, intentId: value?.intentId || null, checkoutIntentId: value?.checkoutIntentId || null, sessionIntent });
    });
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const pageOne = await context.newPage();
  const pageTwo = await context.newPage();
  const fixture = createCheckoutFixture(505, "cod");
  let checkoutPosts = 0;
  let attemptKey = "";
  let recoveryGets = 0;
  let recoveryAttemptId = "";
  let releaseCheckoutResponse;
  const checkoutResponseGate = new Promise((resolve) => { releaseCheckoutResponse = resolve; });
  await context.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/cart/checkout") && request.method() === "POST") {
      checkoutPosts += 1;
      attemptKey = request.headers()["idempotency-key"];
      await checkoutResponseGate;
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: fixture }) });
    }
    if (/\/orders\/my\/checkout-attempts\/[^/]+$/.test(url.pathname) && request.method() === "GET") {
      recoveryGets += 1;
      recoveryAttemptId = decodeURIComponent(url.pathname.split("/").at(-1));
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { status: "confirmed", ...fixture } }) });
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
    await Promise.all([
      pageOne.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" }),
      pageTwo.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" })
    ]);
    await Promise.all([
      pageOne.locator("[data-checkout-submit]").waitFor({ state: "visible" }),
      pageTwo.locator("[data-checkout-submit]").waitFor({ state: "visible" })
    ]);
    await Promise.all([
      pageOne.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false),
      pageTwo.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false)
    ]);
    const intentsBeforeSubmit = await Promise.all([pageOne, pageTwo].map((page) => page.evaluate(() => ({
      sessionIntent: JSON.parse(sessionStorage.getItem("cart_checkout_intent") || "null")?.checkoutIntentId || null,
      activeIntent: JSON.parse(localStorage.getItem("nl-checkout-active-intent-v1:999") || "null")?.checkoutIntentId || null,
      hasWebLocks: Boolean(navigator.locks?.request)
    }))));
    assert.ok(intentsBeforeSubmit[0].sessionIntent, "the first tab has a checkout intent before submitting");
    assert.equal(intentsBeforeSubmit[0].sessionIntent, intentsBeforeSubmit[0].activeIntent, "the shared active pointer matches the submitting tab");
    assert.equal(intentsBeforeSubmit[1].sessionIntent, intentsBeforeSubmit[0].sessionIntent, "both tabs use the same active checkout intent");
    await fillCheckoutDetails(pageOne, "cod");
    await pageOne.locator("[data-checkout-submit]").click();
    await pageTwo.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === true);
    await pageTwo.evaluate(() => document.querySelector("[data-checkout-submit]")?.click());
    assert.equal(checkoutPosts, 1, "a second tab cannot submit while the shared checkout is in flight");
    releaseCheckoutResponse();
    await pageOne.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
    await pageTwo.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" }).catch(async (error) => {
      const browserState = await pageTwo.evaluate((expectedAttemptKey) => {
        const parse = (key) => {
          try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; }
        };
        const attemptKeys = Object.keys(localStorage).filter((key) => key.startsWith("nl-checkout-attempt-v1:") || key.startsWith("nl-checkout-attempt-v2:"));
        const attemptRecords = attemptKeys.map((key) => {
          const value = parse(key);
          return { prefix: key.slice(0, 34), status: value?.status || null, attemptMatches: value?.attemptId === expectedAttemptKey, intentId: value?.intentId || null };
        });
        let sessionIntent = null;
        try { sessionIntent = JSON.parse(sessionStorage.getItem("cart_checkout_intent") || "null")?.checkoutIntentId || null; } catch {}
        return {
          sessionIntent,
          activeIntent: parse("nl-checkout-active-intent-v1:999")?.checkoutIntentId || null,
          attemptRecords,
          storageEvents: window.__qaCheckoutStorageEvents || [],
          successModalState: document.querySelector("[data-order-success-modal]")?.dataset.modalState || null
        };
      }, attemptKey);
      throw new Error(`${error.message}; crossTabDiagnostics=${JSON.stringify({ checkoutPosts, recoveryGets, recoveryAttemptMatches: recoveryAttemptId === attemptKey, intentsBeforeSubmit, browserState })}`);
    });

    assert.equal(checkoutPosts, 1, "the second tab performs no checkout POST");
    assert.equal(attemptKey, intentsBeforeSubmit[0].sessionIntent, "the idempotency key is bound to the shared checkout intent");
    assert.ok(recoveryGets >= 1);
    assert.equal(recoveryAttemptId, attemptKey);
    assert.match(await pageTwo.locator("[data-order-success-modal]").textContent(), /ORD-QA-505/);
    assert.equal(await pageTwo.locator("[data-order-success-modal]").getAttribute("data-order-id"), "505");
    assert.equal(await pageTwo.locator("[data-checkout-submit]").isDisabled(), true, "a recovered order cannot be submitted again in the second tab");
  } finally {
    releaseCheckoutResponse?.();
    await context.close();
  }
});

test("QR checkout has no interim modal and preserves unselected cart items during background sync", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const unselectedItem = {
    id: 22,
    productId: otherProduct.id,
    productName: otherProduct.name,
    productImageUrl: otherProduct.thumbnailUrl,
    sku: otherProduct.sku,
    unitPrice: 100000,
    quantity: 2,
    totalPrice: 200000,
    isSelected: false
  };
  const cartBeforeCheckout = {
    ...selectedCart,
    items: [...selectedCart.items, unselectedItem],
    totalQuantity: 3,
    subtotal: 300000
  };
  const remainingCart = { items: [unselectedItem], totalQuantity: 2, subtotal: 200000 };
  let checkoutSucceeded = false;
  let checkoutAttempts = 0;
  let postCheckoutCartRead = false;
  let detailGets = 0;
  let paymentGets = 0;
  let releaseOrderDetail;
  const orderDetailGate = new Promise((resolve) => { releaseOrderDetail = resolve; });
  let orderDetailStartedResolve;
  const orderDetailStarted = new Promise((resolve) => { orderDetailStartedResolve = resolve; });
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/cart/checkout") && request.method() === "POST") {
      checkoutAttempts += 1;
      checkoutSucceeded = true;
      await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ data: {
          order: { id: 502, orderCode: "ORD-QA-502", status: "pending", paymentMethod: "bank_transfer", paymentStatus: "unpaid", grandTotal: 330000 },
          payment: { id: 602, method: "bank_transfer", status: "pending", amount: 330000 },
          payment_guide: {
            provider: "BANK_PERSONAL_QR",
            status: "pending",
            orderCode: "ORD-QA-502",
            amount: 330000,
            transferContent: "NL ORDQA502",
            qrCodeUrl: "assets/images/payments/bank-personal-qr.png",
            bank: { bankName: "MB Bank", accountName: "QA ACCOUNT", accountNumber: "123456789" }
          }
        } })
      });
    }
    let payload = {};
    if (url.pathname.endsWith("/orders/my/502/payment") && request.method() === "GET") {
      paymentGets += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { payment: {
        id: 602,
        orderId: 502,
        orderCode: "ORD-QA-502",
        paymentTransactionId: 602,
        paymentMethod: "bank_transfer",
        method: "bank_transfer",
        status: "pending",
        amount: 330000,
        canRetry: false,
        paymentGuide: {
          provider: "BANK_PERSONAL_QR",
          status: "pending",
          orderId: 502,
          orderCode: "ORD-QA-502",
          amount: 330000,
          transferContent: "NL ORDQA502",
          qrCodeUrl: "assets/images/payments/bank-personal-qr.png",
          bank: { bankName: "MB Bank", accountName: "QA ACCOUNT", accountNumber: "123456789" }
        }
      } } }) });
    }
    if (url.pathname.endsWith("/orders/my/502") && request.method() === "GET") {
      detailGets += 1;
      orderDetailStartedResolve();
      await orderDetailGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { order: {
        id: 502,
        orderCode: "ORD-QA-502",
        customerName: "Confirmed QA shopper",
        customerEmail: "qa@example.invalid",
        customerPhone: "0900000000",
        shippingAddress: { fullAddress: "Confirmed QA address" },
        status: "pending",
        paymentStatus: "unpaid",
        paymentMethod: "bank_transfer",
        subtotal: 300000,
        discountTotal: 0,
        shippingFee: 30000,
        taxTotal: 30000,
        grandTotal: 330000,
        paidAmount: 0,
        items: [{ productId: product.id, productName: "Official QA shirt", productSku: product.sku, productImageUrl: product.thumbnailUrl, quantity: 3, unitPrice: 100000, totalPrice: 300000 }],
        history: [{ status: "pending" }],
        transactions: [{ id: 602, method: "bank_transfer", status: "pending", amount: 330000 }]
      } } }) });
    }
    if (url.pathname.endsWith("/cart") && request.method() === "GET") {
      if (checkoutSucceeded) {
        postCheckoutCartRead = true;
        await new Promise((resolve) => setTimeout(resolve, 900));
        payload = { data: { cart: remainingCart } };
      } else payload = { data: { cart: cartBeforeCheckout } };
    } else if (url.pathname.endsWith("/products")) payload = { data: { products: [product, otherProduct], pagination: { page: 1, totalPages: 1, total: 2 } } };
    else if (url.pathname.endsWith("/categories")) payload = { data: { categories: [], pagination: { page: 1, totalPages: 1, total: 0 } } };
    else if (url.pathname.endsWith("/wishlist")) payload = { data: { wishlist: [], total: 0 } };
    else if (url.pathname.endsWith("/notifications")) payload = { data: { notifications: [], unreadCount: 0 } };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    await fillCheckoutDetails(page, "bank_transfer");
    await page.waitForFunction(() => [...(window.__checkoutPaymentQrPreloads?.keys() || [])].some((url) => url.includes("bank-personal-qr.652d95dcd1730fad.png")));
    const qrPreloadedAndDecoded = await page.evaluate(async () => { const entry = [...window.__checkoutPaymentQrPreloads.values()][0]; await entry?.ready; return Boolean(entry?.image?.naturalWidth); });
    assert.equal(qrPreloadedAndDecoded, true, "the selected QR asset is downloaded and decoded before checkout");
    assert.equal(await page.evaluate(() => window.__checkoutPaymentQrPreloads.size), 1, "the selected public QR image should preload once while the customer completes checkout");
    await page.locator("[data-checkout-submit]").click();
    await page.waitForFunction(() => document.querySelector("[data-checkout-form]")?.dataset.isSubmitting === "true");
    assert.equal(await page.locator("[data-order-success-modal]").count(), 0, "do not show a pending or placeholder QR modal");
    assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 0);
    assert.equal(await page.locator("[data-order-success-modal] [data-save-payment-qr]").count(), 0);
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });

    assert.equal(checkoutAttempts, 1);
    assert.equal(postCheckoutCartRead, true, "cart reconciliation should start without delaying the success modal");
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "2", "unselected products should remain in the cart badge");
    assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 1);
    const displayedQr = page.locator("[data-order-success-modal] [data-payment-qr-image]");
    await displayedQr.evaluate((image) => image.decode());
    assert.ok(await displayedQr.evaluate((image) => image.naturalWidth > 0));
    assert.match(await displayedQr.getAttribute("src"), /bank-personal-qr\.652d95dcd1730fad\.png$/);
    assert.match(await page.locator("[data-order-success-modal]").textContent(), /Chờ thanh toán/);
    assert.doesNotMatch(await page.locator("[data-order-success-modal]").textContent(), /Đã thanh toán/);
    assert.match(await page.locator("[data-order-success-modal]").textContent(), /Vui lòng hoàn tất thanh toán để tiếp tục/);
    assert.match(await page.locator("[data-order-success-modal]").textContent(), /330\.000/);
    assert.equal(await page.locator("[data-order-success-modal] [data-copy-payment]").count(), 3);
    assert.equal(await page.locator("[data-order-success-modal] [data-save-payment-qr]").count(), 1);

    const cachedItemsDuringSync = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart()?.items?.map((item) => item.id);
    });
    assert.deepEqual(cachedItemsDuringSync, [22]);

    await page.locator("[data-order-success-modal] [data-payment-modal-close]").click();
    assert.equal(await page.locator("[data-order-success-modal]").count(), 0);
    await page.waitForFunction(() => window.location.hash === "#orders/502");
    await orderDetailStarted;
    const previewDetail = page.locator('.customer-order-detail-shell[data-order-detail-preview="true"]');
    await previewDetail.waitFor({ state: "visible" });
    assert.match(await previewDetail.textContent(), /ORD-QA-502/);
    assert.match(await previewDetail.textContent(), /QA shirt/);
    assert.match(await previewDetail.textContent(), /Chờ thanh toán/);
    assert.equal(await previewDetail.locator("[data-order-payment-open='502']").count(), 1, "unpaid bank orders expose a way to reopen payment from the preview");
    assert.equal(detailGets, 1);

    await previewDetail.locator("[data-order-payment-open='502']").click();
    await page.locator(".customer-payment-result-modal").waitFor({ state: "visible" });
    assert.match(await page.locator(".customer-payment-result-modal").textContent(), /ORD-QA-502/);
    assert.equal(paymentGets, 1, "reopening the QR reads the existing order payment");
    await page.locator(".customer-payment-result-modal [data-payment-modal-close]").click();
    assert.equal(page.url().split("#")[1], "orders/502");
    assert.equal(checkoutAttempts, 1, "closing and reopening payment must not create another order");

    releaseOrderDetail();
    await page.locator('.customer-order-detail-shell[data-order-detail-preview="false"]').waitFor({ state: "visible" });
    assert.match(await page.locator(".customer-order-detail-shell").textContent(), /Official QA shirt/, "backend data replaces the immediate preview when it arrives");
    assert.match(await page.locator(".customer-order-detail-shell").textContent(), /Confirmed QA shopper/);
    await page.waitForTimeout(1000);
    assert.equal(await page.locator("[data-cart-badge]").textContent(), "2", "server cart sync should keep unselected products");
    assert.deepEqual(await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart()?.items?.map((item) => item.id);
    }), [22]);
  } finally {
    releaseOrderDetail();
    await context.close();
  }
});

test("closing a confirmed COD popup opens that order immediately and syncs its detail in the background", async () => {
  const orderId = 711;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  let releaseDetail;
  const detailGate = new Promise((resolve) => { releaseDetail = resolve; });
  let detailStartedResolve;
  const detailStarted = new Promise((resolve) => { detailStartedResolve = resolve; });
  const { calls } = await installCheckoutApiMocks(page, {
    orderId,
    paymentMethod: "cod",
    onOrderDetail: async (route, { order }) => {
      detailStartedResolve();
      await detailGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { order: { ...order, customerName: "Backend confirmed shopper", items: [{ ...order.items[0], productName: "Backend confirmed shirt" }] } } }) });
    }
  });

  try {
    await submitMockCheckout(page, "cod");
    const navigationCount = await page.evaluate(() => performance.getEntriesByType("navigation").length);
    await page.locator("[data-order-success-modal] [data-payment-modal-close]").click();
    await page.waitForFunction(() => window.location.hash === "#orders/711");
    await detailStarted;
    const preview = page.locator('.customer-order-detail-shell[data-order-detail-preview="true"]');
    await preview.waitFor({ state: "visible" });
    assert.match(await preview.textContent(), /ORD-QA-711/);
    assert.match(await preview.textContent(), /QA shirt/);
    assert.equal(await preview.locator("[data-order-payment-open]").count(), 0, "COD does not show an online payment action");
    assert.equal(await page.locator(".customer-order-detail-loading").count(), 0, "confirmed checkout data renders without waiting on the detail API");
    assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), navigationCount, "hash routing does not reload the website");
    assert.equal(calls.checkoutPosts, 1);
    assert.equal(calls.detailGets, 1);

    releaseDetail();
    await page.locator('.customer-order-detail-shell[data-order-detail-preview="false"]').waitFor({ state: "visible" });
    assert.match(await page.locator(".customer-order-detail-shell").textContent(), /Backend confirmed shirt/);
    assert.match(await page.locator(".customer-order-detail-shell").textContent(), /Backend confirmed shopper/);
  } finally {
    releaseDetail();
    await context.close();
  }
});

test("MoMo success popup closes with Escape to its exact pending order even when detail refresh fails", async () => {
  const orderId = 712;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const { fixture, calls } = await installCheckoutApiMocks(page, {
    orderId,
    paymentMethod: "momo",
    onOrderDetail: (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "Mock detail refresh unavailable" }) })
  });

  try {
    await submitMockCheckout(page, "momo");
    assert.equal(await page.locator("[data-order-success-modal] [data-payment-qr-image]").count(), 1);
    assert.match(await page.locator("[data-order-success-modal]").textContent(), /Chờ thanh toán/);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.location.hash === "#orders/712");
    const detail = page.locator('.customer-order-detail-shell[data-order-detail-preview="true"]');
    await detail.waitFor({ state: "visible" });
    assert.match(await detail.textContent(), new RegExp(fixture.order.orderCode));
    assert.match(await detail.textContent(), /Chờ thanh toán/);
    assert.equal(await detail.locator("[data-order-payment-open='712']").count(), 1);
    assert.equal(calls.detailGets, 1);

    await detail.locator("[data-order-payment-open='712']").click();
    const reopenedPayment = page.locator(".customer-payment-result-modal");
    await reopenedPayment.waitFor({ state: "visible" });
    assert.match(await reopenedPayment.textContent(), new RegExp(fixture.order.orderCode));
    assert.match(await reopenedPayment.textContent(), /Chờ thanh toán/);
    assert.equal(calls.paymentGets, 1, "reopening MoMo QR retrieves the existing payment transaction");
    await reopenedPayment.locator("[data-payment-modal-close]").click();
    assert.equal(page.url().split("#")[1], "orders/712");
    assert.equal(calls.checkoutPosts, 1);
    assert.equal(calls.orderWrites, 1, "only the original checkout POST was made; closing and reopening QR created no transaction");
  } finally {
    await context.close();
  }
});

test("Xem đơn hàng and backdrop dismissal use only the confirmed order id", async () => {
  const scenarios = [
    { orderId: 713, paymentMethod: "cod", action: "view", viewport: { width: 390, height: 844 } },
    { orderId: 714, paymentMethod: "bank_transfer", action: "backdrop", viewport: { width: 1440, height: 900 } }
  ];

  for (const scenario of scenarios) {
    const context = await browser.newContext({ viewport: scenario.viewport });
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "qa-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
    });
    const page = await context.newPage();
    const { fixture, calls } = await installCheckoutApiMocks(page, scenario);
    try {
      await submitMockCheckout(page, scenario.paymentMethod);
      if (scenario.action === "view") {
        await page.locator("[data-order-success-view]").click();
      } else {
        await page.locator("[data-order-success-modal]").evaluate((overlay) => overlay.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      }
      await page.waitForFunction((id) => window.location.hash === `#orders/${id}`, scenario.orderId);
      assert.equal(page.url().split("#")[1], `orders/${scenario.orderId}`);
      assert.notEqual(page.url().split("#")[1], "orders");
      await page.locator(".customer-order-detail-shell").waitFor({ state: "visible" });
      assert.match(await page.locator(".customer-order-detail-shell").textContent(), new RegExp(fixture.order.orderCode));
      assert.equal(calls.checkoutPosts, 1);
    } finally {
      await context.close();
    }
  }
});

test("unresolved recovery removes the warning area and allows a safe same-key retry", async () => {
  const orderId = 715;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, {
    orderId,
    paymentMethod: "cod",
    checkoutResponse: (route, fixture, currentCalls) => currentCalls.checkoutPosts === 1
      ? route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: { order: { orderCode: "ORD-QA-MISSING-ID", status: "pending", paymentMethod: "cod", paymentStatus: "unpaid" }, payment: { method: "cod", status: "pending" }, paymentGuide: null } }) })
      : route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: fixture }) })
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-submit]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    await fillCheckoutDetails(page, "cod");
    await page.locator("[data-checkout-submit]").click();
    await page.waitForFunction(() => {
      const intent = JSON.parse(sessionStorage.getItem("cart_checkout_intent") || "null");
      const attempt = JSON.parse(localStorage.getItem(`nl-checkout-attempt-v2:999:${intent?.checkoutIntentId}`) || "null");
      return attempt?.status === "unknown" && document.querySelector("[data-checkout-submit]")?.disabled === false;
    });
    assert.equal(page.url().split("#")[1], "checkout");
    assert.equal(calls.checkoutPosts, 1);
    assert.equal(calls.recoveryGets, 5, "automatic order lookup has a fixed bound");
    assert.equal(await page.locator("[data-checkout-submit-status]").count(), 0);
    assert.equal(calls.detailGets, 0);
    assert.equal(await page.locator("[data-order-success-modal]").count(), 0, "an unconfirmed result must never be reported as success");

    await page.locator("[data-checkout-submit]").click();
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
    assert.equal(calls.checkoutPosts, 2);
    assert.equal(calls.checkoutKeys[1], calls.checkoutKeys[0], "an unresolved attempt retries with the same server-enforced unique order key");
  } finally {
    await context.close();
  }
});
test("a rejected MoMo payment session rolls back cleanly and a later attempt gets a fresh key", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  const { calls } = await installCheckoutApiMocks(page, {
    orderId: 716,
    paymentMethod: "momo",
    checkoutResponse: (route, fixture, currentCalls) => currentCalls.checkoutPosts === 1
      ? route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ message: "Payment session unavailable", error: { code: "MOMO_PAYMENT_GUIDE_FAILED" } }) })
      : route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: fixture }) })
  });

  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-submit]")?.disabled === false);
    await fillCheckoutDetails(page, "momo");
    await page.locator("[data-checkout-submit]").click();
    await page.locator('[data-order-success-modal][data-modal-state="error"]').waitFor({ state: "visible" });
    const firstKey = calls.checkoutKeys[0];
    assert.ok(firstKey);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-attempt-v1:999")), null);
    assert.equal(await page.evaluate(() => localStorage.getItem("nl-checkout-idempotency-v1:999")), null);

    await page.locator('[data-order-success-modal][data-modal-state="error"] [data-payment-modal-close]').first().click();
    await page.locator("[data-checkout-submit]").click();
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });
    assert.equal(calls.checkoutPosts, 2);
    assert.notEqual(calls.checkoutKeys[1], firstKey, "a confirmed rollback starts a fresh checkout intent");
    assert.equal(await page.locator('[data-order-success-modal] [data-payment-qr-image]').count(), 1);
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

test("customer logout returns home immediately from every customer route", async () => {
  const routes = ["home", "products", "product-detail/11", "profile", "orders", "cart", "wishlist", "checkout"];
  for (const routeName of routes) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "qa-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 991, name: "QA shopper", email: "qa@example.invalid" }));
    });
    const page = await context.newPage();
    await page.route(`${apiBase}/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      let data = {};
      if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
      else if (url.pathname.endsWith("/auth/logout")) data = {};
      else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
      else if (url.pathname.endsWith("/categories")) data = { categories: [] };
      else if (url.pathname.endsWith("/cart")) data = { cart: { items: [], totalQuantity: 0, subtotal: 0 } };
      else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
      else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
      else if (url.pathname.endsWith("/users/profile")) data = { user: { id: 991, name: "QA shopper", email: "qa@example.invalid" } };
      else if (url.pathname.endsWith("/users/profile/addresses")) data = { addresses: [] };
      else if (url.pathname.endsWith("/users/profile/social-connections")) data = { connections: [] };
      else if (url.pathname.endsWith("/users/profile/payment-methods")) data = { paymentMethods: [] };
      else if (url.pathname.endsWith("/orders/my")) data = { orders: [] };
      else if (/\/products\/\d+$/.test(url.pathname)) data = { product: { ...product, variants: [] } };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    });

    try {
      await page.goto(`${baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
      if (routeName !== "home") {
        await page.evaluate((hash) => { window.location.hash = `#${hash}`; }, routeName);
        await page.waitForFunction((hash) => window.location.hash === `#${hash}`, routeName);
      }
      await page.locator("[data-popover-toggle='user']").waitFor({ state: "visible" });
      await page.locator("[data-popover-toggle='user']").click();
      await page.locator("[data-customer-logout]").click();
      await page.waitForFunction(() => window.location.hash === "#home");
      await page.locator(".header-login-button").waitFor({ state: "visible" });
      await page.locator(".toast-success").filter({ hasText: "Đăng xuất thành công" }).waitFor({ state: "visible" });
      assert.equal(await page.evaluate(() => localStorage.getItem("fashion-customer-user")), null, routeName);
      assert.equal(await page.evaluate(() => localStorage.getItem("fashion-customer-access-token")), null, routeName);
      assert.equal(await page.locator("[data-customer-logout]").count(), 0, routeName);
      if (routeName !== "home") {
        await page.goBack();
        await page.waitForFunction(() => window.location.hash === "#home");
        assert.equal(await page.locator(".header-login-button").count(), 1, `Back must not restore the signed-in header from ${routeName}`);
      }
    } finally {
      await context.close();
    }
  }
});

test("customer Back navigation cannot restore a private route or create a stale checkout after logout", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 995, name: "Old shopper", email: "old@example.invalid" }));
  });
  const page = await context.newPage();
  await page.route(`${apiBase}/**`, async (route) => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/auth/logout")) data = {};
    else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
    else if (url.pathname.endsWith("/categories")) data = { categories: [] };
    else if (url.pathname.endsWith("/cart")) data = { cart: selectedCart };
    else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/users/profile")) data = { user: { id: 995, name: "Old shopper", address: { line1: "PRIVATE BACK ADDRESS" } } };
    else if (url.pathname.endsWith("/users/profile/addresses")) data = { addresses: [] };
    else if (url.pathname.endsWith("/users/profile/social-connections")) data = { connections: [] };
    else if (url.pathname.endsWith("/users/profile/payment-methods")) data = { paymentMethods: [] };
    else if (url.pathname.endsWith("/orders/my")) data = { orders: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => { window.location.hash = "#profile"; });
    await page.getByText("PRIVATE BACK ADDRESS").first().waitFor({ state: "visible" });
    await page.evaluate(() => { window.location.hash = "#orders"; });
    await page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/orders/my"));
    await page.evaluate(() => { window.location.hash = "#checkout"; });
    await page.locator("[data-checkout-form]").waitFor({ state: "visible" });
    await page.locator("[data-popover-toggle='user']").click();
    await page.locator("[data-customer-logout]").click();
    await page.waitForFunction(() => window.location.hash === "#home");
    for (let index = 0; index < 3; index += 1) {
      await page.goBack();
      await page.waitForFunction(() => window.location.hash === "#home");
      assert.equal(await page.locator("body").innerText().then((text) => text.includes("PRIVATE BACK ADDRESS")), false);
      assert.equal(await page.evaluate(() => sessionStorage.getItem("pending_checkout_intent")), null);
    }
  } finally {
    await context.close();
  }
});

test("customer logout returns home safely and reports when server revocation is unconfirmed", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 997, name: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  await page.route(`${apiBase}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/logout")) {
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ success: false, message: "Unavailable" }) });
    }
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
    else if (url.pathname.endsWith("/categories")) data = { categories: [] };
    else if (url.pathname.endsWith("/cart")) data = { cart: { items: [], totalQuantity: 0, subtotal: 0 } };
    else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });
  try {
    await page.goto(`${baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-popover-toggle='user']").click();
    await page.locator("[data-customer-logout]").click();
    await page.waitForFunction(() => window.location.hash === "#home");
    await page.locator(".header-login-button").waitFor({ state: "visible" });
    await page.getByText("chưa xác nhận thu hồi phiên trên máy chủ.").waitFor({ state: "visible" });
    assert.equal(await page.getByText("Đăng xuất thành công").count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("fashion-customer-user")), null);
  } finally {
    await context.close();
  }
});

test("checkout sanitizes null address fields and requires missing delivery details", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const province = VIETNAM_ADMINISTRATIVE_2025[0];
  const ward = province.wards[0];
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 996, fullName: "QA shopper", email: "qa@example.invalid" }));
  });
  const page = await context.newPage();
  await page.route(`${apiBase}/**`, async (route) => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
    else if (url.pathname.endsWith("/categories")) data = { categories: [] };
    else if (url.pathname.endsWith("/cart")) data = { cart: selectedCart };
    else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/users/profile")) data = { user: { id: 996, fullName: "QA shopper", email: "qa@example.invalid" } };
    else if (url.pathname.endsWith("/users/profile/addresses")) data = { addresses: [{
      id: 61,
      recipientName: "null",
      phone: "0900000000",
      email: "qa@example.invalid",
      detailAddress: "undefined",
      provinceCode: String(province.code),
      provinceName: province.name,
      wardCode: String(ward.code),
      wardName: ward.name,
      country: "null",
      isDefault: true
    }] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });
  try {
    await page.goto(`${baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-form]").waitFor({ state: "visible" });
    await page.getByText("Địa chỉ đã lưu còn thiếu thông tin", { exact: false }).waitFor({ state: "visible" });
    assert.equal(await page.locator("[name='customerName']").inputValue(), "");
    assert.equal(await page.locator("[name='line1']").inputValue(), "");
    await page.locator("[data-checkout-submit]").click();
    const text = await page.locator("body").innerText();
    assert.equal(/\b(null|undefined)\b/i.test(text), false);
    assert.equal(text.includes("Vui lòng nhập họ tên người nhận"), true);
    assert.equal(text.includes("Vui lòng nhập địa chỉ giao hàng"), true);
  } finally {
    await context.close();
  }
});

test("slow logout clears private state immediately and ignores a late profile response", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 992, name: "Old account", email: "old@example.invalid" }));
    localStorage.setItem("nl-checkout-active-intent-v1:992", JSON.stringify({ checkoutIntentId: "checkout-intent-992-1234567890", checkoutMode: "cart" }));
    localStorage.setItem("nl-checkout-idempotency-v2:992:checkout-intent-992-1234567890", "old-idempotency-key");
    localStorage.setItem("nl-checkout-attempt-v2:992:checkout-intent-992-1234567890", JSON.stringify({ status: "unknown", attemptId: "old-attempt-key-123456" }));
    localStorage.setItem("nl-store-chatbot-history", JSON.stringify([{ sender: "user", text: "PRIVATE OLD MESSAGE" }]));
    localStorage.setItem("nl-store-chatbot-conversation-id", "old-conversation-id");
    localStorage.setItem("nl-public-json-v1:products", JSON.stringify({ products: ["public-cache"] }));
    localStorage.setItem("fashion_admin_access_token", "separate-admin-session");
    sessionStorage.setItem("fashion-customer-session-access-token", "session-qa-token");
    sessionStorage.setItem("pending_checkout_intent", JSON.stringify({ version: 1, action: "BUY_NOW", productId: 11 }));
    sessionStorage.setItem("buy_now_checkout", JSON.stringify({ mode: "buy_now", items: [{ product_id: 11 }] }));
    sessionStorage.setItem("cart_checkout_intent", JSON.stringify({ checkoutIntentId: "checkout-intent-992-1234567890" }));
  });
  const page = await context.newPage();
  let releaseLogout;
  let releaseProfile;
  const logoutGate = new Promise((resolve) => { releaseLogout = resolve; });
  const profileGate = new Promise((resolve) => { releaseProfile = resolve; });
  let logoutRequestSeen = false;
  const authRequests = [];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    authRequests.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.endsWith("/auth/logout")) {
      logoutRequestSeen = true;
      await logoutGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    }
    if (url.pathname.endsWith("/users/profile")) {
      await profileGate;
      try {
        return await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { user: { id: 992, name: "Old account", email: "old@example.invalid", address: { line1: "PRIVATE OLD ADDRESS" } } } }) });
      } catch { return; }
    }
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
    else if (url.pathname.endsWith("/categories")) data = { categories: [] };
    else if (url.pathname.endsWith("/cart")) data = { cart: { items: [], totalQuantity: 0, subtotal: 0 } };
    else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/users/profile/addresses")) data = { addresses: [] };
    else if (url.pathname.endsWith("/users/profile/social-connections")) data = { connections: [] };
    else if (url.pathname.endsWith("/users/profile/payment-methods")) data = { paymentMethods: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => { window.location.hash = "#profile"; });
    const profileRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/users/profile"));
    await profileRequest;
    await page.locator("[data-popover-toggle='user']").click();
    await page.locator("[data-customer-logout]").click();
    await page.waitForFunction(() => window.location.hash === "#home");
    await page.locator(".header-login-button").waitFor({ state: "visible" });
    assert.deepEqual(await page.evaluate(() => ({
      user: localStorage.getItem("fashion-customer-user"),
      token: localStorage.getItem("fashion-customer-access-token"),
      sessionToken: sessionStorage.getItem("fashion-customer-session-access-token"),
      pending: sessionStorage.getItem("pending_checkout_intent"),
      buyNow: sessionStorage.getItem("buy_now_checkout"),
      cartIntent: sessionStorage.getItem("cart_checkout_intent"),
      activeIntent: localStorage.getItem("nl-checkout-active-intent-v1:992"),
      checkoutAttempt: localStorage.getItem("nl-checkout-attempt-v2:992:checkout-intent-992-1234567890"),
      checkoutKey: localStorage.getItem("nl-checkout-idempotency-v2:992:checkout-intent-992-1234567890"),
      chatbotHistory: localStorage.getItem("nl-store-chatbot-history"),
      chatbotConversation: localStorage.getItem("nl-store-chatbot-conversation-id"),
      publicCache: localStorage.getItem("nl-public-json-v1:products"),
      adminToken: localStorage.getItem("fashion_admin_access_token"),
      syncAccountId: JSON.parse(localStorage.getItem("fashion-customer-auth-sync") || "{}").accountId
    })), {
      user: null,
      token: null,
      sessionToken: null,
      pending: null,
      buyNow: null,
      cartIntent: null,
      activeIntent: null,
      checkoutAttempt: null,
      checkoutKey: null,
      chatbotHistory: null,
      chatbotConversation: null,
      publicCache: JSON.stringify({ products: ["public-cache"] }),
      adminToken: "separate-admin-session",
      syncAccountId: "992"
    });
    assert.equal(logoutRequestSeen, true, "server revocation starts in the background");
    assert.equal(authRequests.some((entry) => entry.includes("/users/profile")), true);

    releaseProfile();
    await page.waitForTimeout(150);
    assert.equal(await page.locator("body").innerText().then((text) => text.includes("PRIVATE OLD ADDRESS")), false);

    releaseLogout();
    await page.getByText("Đăng xuất thành công").waitFor({ state: "visible" });

    await page.evaluate(async () => {
      const { customerAuth } = await import("/customer/assets/js/customer-auth.js?v=20261205-logout-security-v1");
      await customerAuth.completeExternalLogin({
        provider: "test",
        accessToken: "replacement-token",
        user: { id: 993, name: "New account", email: "new@example.invalid" }
      }, true, { deferVerification: true });
    });
    await page.locator("[data-popover-toggle='user']").waitFor({ state: "visible" });
    await page.locator("[data-popover-toggle='user']").click();
    await page.locator("[data-popover='user']").getByText("New account").waitFor({ state: "visible" });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("fashion-customer-user") || "{}").id), 993);
    assert.equal(await page.locator("body").innerText().then((text) => text.includes("PRIVATE OLD ADDRESS")), false);
  } finally {
    releaseProfile();
    releaseLogout();
    await context.close();
  }
});

test("customer logout synchronizes session-only tokens across tabs", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 994, name: "Shared account", email: "shared@example.invalid" }));
    sessionStorage.setItem("fashion-customer-session-access-token", "session-only-token");
  });
  const [logoutPage, otherPage] = await Promise.all([context.newPage(), context.newPage()]);
  const installMocks = async (page) => page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/auth/logout")) data = {};
    else if (url.pathname.endsWith("/products")) data = { products: [product], pagination: { page: 1, totalPages: 1, total: 1 } };
    else if (url.pathname.endsWith("/categories")) data = { categories: [] };
    else if (url.pathname.endsWith("/cart")) data = { cart: { items: [], totalQuantity: 0, subtotal: 0 } };
    else if (url.pathname.endsWith("/wishlist")) data = { wishlist: [], total: 0 };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/users/profile")) data = { user: { id: 994, name: "Shared account", email: "shared@example.invalid" } };
    else if (url.pathname.endsWith("/users/profile/addresses")) data = { addresses: [{ id: 1, recipientName: "Shared account", phone: "0900000000", email: "shared@example.invalid", detailAddress: "SHARED PRIVATE ADDRESS", wardName: "Ward A", provinceName: "Province A", country: "Vietnam", isDefault: true }] };
    else if (url.pathname.endsWith("/users/profile/social-connections")) data = { connections: [] };
    else if (url.pathname.endsWith("/users/profile/payment-methods")) data = { paymentMethods: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });
  await installMocks(logoutPage);
  await installMocks(otherPage);
  try {
    await Promise.all([
      logoutPage.goto(`${baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" }),
      otherPage.goto(`${baseUrl}/customer/#profile`, { waitUntil: "domcontentloaded" })
    ]);
    await otherPage.getByText("SHARED PRIVATE ADDRESS").waitFor({ state: "visible" });
    await logoutPage.locator("[data-popover-toggle='user']").click();
    await logoutPage.locator("[data-customer-logout]").click();
    await Promise.all([
      logoutPage.waitForFunction(() => window.location.hash === "#home"),
      otherPage.waitForFunction(() => window.location.hash === "#home")
    ]);
    await otherPage.locator(".header-login-button").waitFor({ state: "visible" });
    assert.equal(await otherPage.evaluate(() => sessionStorage.getItem("fashion-customer-session-access-token")), null);
    assert.equal(await otherPage.locator("body").innerText().then((text) => text.includes("SHARED PRIVATE ADDRESS")), false);
  } finally {
    await context.close();
  }
});
