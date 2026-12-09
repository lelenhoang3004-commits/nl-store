import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
const product = {
  id: 11,
  name: "Instant cart hoodie",
  sku: "INSTANT-11",
  price: 180000,
  salePrice: null,
  thumbnailUrl: "https://nl-store.pages.dev/assets/images/catalog/bbaef575e8c4949aee22-thumb.webp",
  stock: 5,
  variantCount: 0,
  hasVariants: false
};

let browsers = {};
let frontendServer;

before(async () => {
  frontendServer = await startFrontendTestServer();
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browsers = {
    Chromium: await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }),
    WebKit: await webkit.launch({ headless: true })
  };
});

after(async () => {
  try {
    await Promise.all(Object.values(browsers).map((browser) => browser.close()));
  } finally {
    await frontendServer?.close();
  }
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function installAuth(context) {
  return context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 999, name: "QA shopper", fullName: "QA shopper", email: "qa@example.invalid" }));
  });
}

test("non-variant adds are immediate, preserve repeated clicks, and do not wait for GET", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1366, height: 900 }]) {
      const context = await browser.newContext({ viewport });
      await installAuth(context);
      const page = await context.newPage();
      const initialCartReadGate = deferred();
      const initialCartReadStarted = deferred();
      const addGates = [deferred(), deferred()];
      const addStarted = [deferred(), deferred()];
      const requests = [];
      let cartReads = 0;
      let addPosts = 0;

      await page.route(`${apiBase}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
        requests.push({ path: url.pathname, method: request.method() });
        if (url.pathname.endsWith("/products/11")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { product } }) });
        }
        if (url.pathname.endsWith("/products")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products: [product], pagination: { page: 1, totalPages: 1, totalItems: 1 } } }) });
        }
        if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
          const postIndex = addPosts++;
          addStarted[postIndex]?.resolve(JSON.parse(request.postData() || "{}"));
          await (addGates[postIndex] || addGates.at(-1)).promise;
          const quantity = postIndex + 1;
          const confirmedCart = { items: [{ id: 31, productId: 11, productName: product.name, productSku: product.sku, productImageUrl: product.thumbnailUrl, quantity, unitPrice: product.price, totalPrice: product.price * quantity, isSelected: true }], totalQuantity: quantity, subtotal: product.price * quantity };
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: confirmedCart } }) });
        }
        if (url.pathname.endsWith("/cart") && request.method() === "GET") {
          cartReads += 1;
          if (cartReads === 1) {
            initialCartReadStarted.resolve();
            await initialCartReadGate.promise;
          }
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } }) });
        }
        if (url.pathname.endsWith("/wishlist")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { wishlist: [], total: 0 } }) });
        if (url.pathname.endsWith("/notifications")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { notifications: [], unreadCount: 0 } }) });
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
      });

      try {
        page.setDefaultTimeout(5000);
        await page.goto(`${frontendServer.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
        const addButton = page.locator("[data-add-to-cart][data-product-id='11']").first();
        await addButton.waitFor({ state: "visible" });
        await Promise.race([
          initialCartReadStarted.promise,
          page.waitForTimeout(5000).then(() => { throw new Error(`Initial cart GET did not start. Seen requests: ${JSON.stringify(requests)}`); })
        ]);
        assert.equal(await addButton.evaluate((button) => button.closest("[data-product-card]").dataset.productHasVariantMetadata), "true");
        const timing = await page.evaluate(() => {
          const button = document.querySelector("[data-add-to-cart][data-product-id='11']");
          const startedAt = performance.now();
          button.click();
          return {
            elapsedMs: performance.now() - startedAt,
            badge: document.querySelector("[data-cart-badge]")?.textContent,
            label: button.textContent.trim(),
            disabled: button.disabled,
            busy: button.getAttribute("aria-busy"),
            spinnerCount: button.querySelectorAll(".fa-spinner, [role='progressbar']").length,
            successToastCount: document.querySelectorAll(".toast-success").length
          };
        });
        assert.equal(timing.badge, "1", `${engine} ${viewport.width}px badge should update synchronously`);
        assert.ok(timing.elapsedMs < 50, `${engine} ${viewport.width}px optimistic update took ${timing.elapsedMs}ms`);
        assert.equal(timing.label, "Thêm giỏ");
        assert.equal(timing.disabled, false);
        assert.equal(timing.busy, null);
        assert.equal(timing.spinnerCount, 0);
        assert.equal(timing.successToastCount, 1, `${engine} success confirmation should render in the click task`);

        const postBody = await Promise.race([
          addStarted[0].promise,
          page.waitForTimeout(5000).then(() => { throw new Error(`Cart POST did not start. Seen requests: ${JSON.stringify(requests)}`); })
        ]);
        assert.equal(String(postBody.productId ?? postBody.product_id), "11");
        assert.equal(postBody.quantity, 1);
        assert.equal(requests.filter((item) => item.path.endsWith("/products/11")).length, 0, "catalog variant metadata should avoid a product detail preflight");
        await page.locator(".toast-success").waitFor({ state: "visible" });

        await addButton.evaluate((button) => button.click());
        await page.waitForFunction(() => document.querySelector("[data-cart-badge]")?.textContent === "2");
        assert.equal(addPosts, 1, "a second intentional click is queued while the first POST runs");

        await page.locator("[data-cart-link]").click();
        await page.locator("[data-cart-optimistic-item]").waitFor({ state: "visible" });
        assert.match(await page.locator("[data-cart-cache-preview]").innerText(), /Instant cart hoodie[\s\S]*Đang đồng bộ/);
        assert.match(await page.locator("[data-cart-cache-preview]").innerText(), /× 2/);
        assert.equal(cartReads, 1, "cart preview must not start another GET while the add POST is pending");
        assert.equal(await page.locator(".customer-cart-cache-spinner").count(), 0, "the pending add status is text, not a spinner");

        addGates[0].resolve();
        const secondPostBody = await Promise.race([
          addStarted[1].promise,
          page.waitForTimeout(5000).then(() => { throw new Error("Second intentional add was not sent after the first confirmation."); })
        ]);
        assert.equal(String(secondPostBody.productId ?? secondPostBody.product_id), "11");
        assert.equal(secondPostBody.quantity, 1);
        assert.equal(await page.locator("[data-cart-badge]").textContent(), "2");
        addGates[1].resolve();
        await page.waitForFunction(() => document.querySelector("[data-cart-item-pending]") === null && document.querySelector("[data-cart-badge]")?.textContent === "2", null, { timeout: 5000 });
        await page.waitForTimeout(100);
        const resolvedCartUi = await page.evaluate(() => ({
          hash: location.hash,
          badge: document.querySelector("[data-cart-badge]")?.textContent,
          mainText: document.querySelector("main")?.innerText?.slice(0, 300),
          rows: [...document.querySelectorAll("[data-cart-item]")].map((row) => ({ id: row.dataset.productId, text: row.innerText })),
          success: document.querySelector(".toast-success")?.innerText,
          error: document.querySelector(".toast-error")?.innerText
        }));
        assert.equal(resolvedCartUi.rows.length, 1, JSON.stringify(resolvedCartUi));
        assert.equal(resolvedCartUi.rows[0].id, "11");
        assert.match(resolvedCartUi.success || "", /Đã thêm sản phẩm vào giỏ hàng/);
        assert.equal(await page.locator("[data-cart-item-pending]").count(), 0, "the server response replaces the optimistic row");
        assert.equal(cartReads, 1, "the POST cart snapshot is enough; no follow-up GET is sent");

        initialCartReadGate.resolve();
        await page.waitForTimeout(80);
        const cachedCart = await page.evaluate(async () => {
          const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
          return customerCart.getCachedCart();
        });
        assert.equal(cachedCart.totalQuantity, 2, "a stale empty GET cannot overwrite the confirmed adds");
        assert.equal(cachedCart.items[0].productId, 11);
        assert.equal(cachedCart.items[0].quantity, 2);
        assert.equal(addPosts, 2);
      } finally {
        initialCartReadGate.resolve();
        addGates.forEach((gate) => gate.resolve());
        await context.close();
      }
    }
  }
});

test("unknown variant metadata never guesses that a product is variant-free", async () => {
  const catalogProduct = {
    ...product,
    id: 14,
    name: "Metadata pending item"
  };
  delete catalogProduct.variantCount;
  delete catalogProduct.hasVariants;
  const variantProduct = {
    ...catalogProduct,
    variants: [{ id: 1401, size: "M", color: "Đen", stock: 2, price: 180000, status: "active" }]
  };
  let cartPosts = 0;
  let detailReads = 0;
  for (const [engine, browser] of Object.entries(browsers)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await installAuth(context);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.route(`${apiBase}/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
      if (url.pathname.endsWith("/products/14")) {
        detailReads += 1;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { product: variantProduct } }) });
      }
      if (url.pathname.endsWith("/products")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products: [catalogProduct], pagination: { page: 1, totalPages: 1, totalItems: 1 } } }) });
      if (url.pathname.endsWith("/cart/items") && request.method() === "POST") cartPosts += 1;
      if (url.pathname.endsWith("/cart")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } }) });
      if (url.pathname.endsWith("/wishlist")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { wishlist: [], total: 0 } }) });
      if (url.pathname.endsWith("/notifications")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { notifications: [], unreadCount: 0 } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
    });
    try {
      await page.goto(`${frontendServer.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-add-to-cart][data-product-id='14']").first().click();
      await page.locator("[data-variant-color]").waitFor({ state: "visible" });
      assert.match(page.url(), /#product-detail\/14$/);
      assert.equal(await page.locator("[data-variant-colors]").evaluate((node) => node.closest(".product-detail-option-group").classList.contains("is-selection-highlighted")), true);
      assert.equal(await page.locator("[data-variant-color]").first().evaluate((button) => button.classList.contains("is-selected")), false, `${engine}: do not select a variant for the customer`);
      assert.equal(cartPosts, 0, `${engine}: unknown metadata cannot send an add request`);
      assert.equal(await page.locator("[data-cart-badge]").textContent(), "0");
      assert.ok(detailReads > 0);
    } finally {
      await context.close();
    }
  }
});

test("a failed add restores the exact cached quantity and existing cart lines", async () => {
  const context = await browsers.Chromium.newContext({ viewport: { width: 1366, height: 900 } });
  await installAuth(context);
  const page = await context.newPage();
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary cart failure" }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const result = await page.evaluate(async (snapshot) => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      customerCart.setCachedCart(snapshot);
      const operation = customerCart.beginOptimisticAdd({ productId: 11, quantity: 1 }, snapshot.product);
      const preview = customerCart.getCachedCart();
      let failed = false;
      try {
        await customerCart.addItem({ productId: 11, quantity: 1 }, { optimisticOperation: operation });
      } catch {
        failed = true;
      }
      return { preview, failed, rolledBack: customerCart.getCachedCart() };
    }, {
      items: [{ id: 90, productId: 90, productName: "Existing item", quantity: 2, unitPrice: 50000, totalPrice: 100000, isSelected: true }],
      totalQuantity: 2,
      subtotal: 100000,
      product: { id: 11, name: product.name, sku: product.sku, price: product.price, stock: product.stock }
    });

    assert.equal(result.preview.totalQuantity, 3);
    assert.equal(result.preview.items.length, 2);
    assert.equal(result.failed, true);
    assert.equal(result.rolledBack.totalQuantity, 2);
    assert.deepEqual(result.rolledBack.items.map((item) => item.productId), [90]);
    assert.equal(result.rolledBack.items[0].quantity, 2);
    assert.equal(result.rolledBack.items[0].totalPrice, 100000);
  } finally {
    await context.close();
  }
});

test("an add already sent for an old account cannot populate the next account's cart", async () => {
  const context = await browsers.Chromium.newContext({ viewport: { width: 1366, height: 900 } });
  await installAuth(context);
  const page = await context.newPage();
  const addGate = deferred();
  const addStarted = deferred();
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    if (url.pathname.endsWith("/cart/items") && request.method() === "POST") {
      addStarted.resolve();
      await addGate.promise;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: {
        items: [{ id: 31, productId: 11, productName: product.name, quantity: 1, unitPrice: product.price, totalPrice: product.price, isSelected: true }],
        totalQuantity: 1,
        subtotal: product.price
      } } }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      const operation = customerCart.beginOptimisticAdd({ productId: 11, quantity: 1 }, { name: "Old account item", price: 180000 });
      window.__queuedAccountAdd = customerCart.addItem({ productId: 11, quantity: 1 }, { optimisticOperation: operation }).catch((error) => error.code || "failed");
    });
    await Promise.race([
      addStarted.promise,
      page.waitForTimeout(5000).then(() => { throw new Error("Old account add did not reach the API."); })
    ]);

    const beforeSwitch = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart()?.totalQuantity;
    });
    assert.equal(beforeSwitch, 1);

    await page.evaluate(() => {
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 1000, name: "New account" }));
      window.dispatchEvent(new CustomEvent("fashion-customer-auth-changed", { detail: { reason: "login" } }));
    });
    const afterSwitch = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart();
    });
    assert.equal(afterSwitch?.totalQuantity || 0, 0);
    assert.equal(Boolean(afterSwitch?.items?.some((item) => item.productId === 11)), false);

    addGate.resolve();
    const oldAddResult = await page.evaluate(async () => await window.__queuedAccountAdd);
    assert.equal(oldAddResult.totalQuantity, 0, "the old account response is ignored for the active account");
    const afterOldResponse = await page.evaluate(async () => {
      const { customerCart } = await import(new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href).href);
      return customerCart.getCachedCart();
    });
    assert.equal(afterOldResponse?.totalQuantity || 0, 0);
    assert.equal(Boolean(afterOldResponse?.items?.some((item) => item.productId === 11)), false);
  } finally {
    addGate.resolve();
    await context.close();
  }
});
