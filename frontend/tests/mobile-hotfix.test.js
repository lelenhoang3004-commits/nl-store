import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { createProductGrid } from "../customer/components/product-grid/product-grid.js";
import { createProductPaginationModel } from "../admin/products/pagination.js";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let server;
let useWebKit = false;

before(async () => {
  server = await startFrontendTestServer();
  useWebKit = process.env.HOTFIX_BROWSER === "webkit";
  const engine = useWebKit ? webkit : chromium;
  const candidates = useWebKit ? [] : [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean);
  const executablePath = candidates.find((candidate) => existsSync(candidate));
  browser = await engine.launch({ headless: true, ...(!useWebKit && executablePath ? { executablePath } : {}) });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

test("product pagination follows result totals and stays compact", () => {
  const noProducts = createProductGrid({ items: [], totalPages: 9, pageSize: 10, serverPaginated: true, onPageChange: "changePage" });
  assert.doesNotMatch(noProducts, /class="product-pagination"/);

  const products = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, name: `Product ${index + 1}` }));
  const onePage = createProductGrid({ items: products, totalPages: 1, pageSize: 10, serverPaginated: true, onPageChange: "changePage" });
  assert.doesNotMatch(onePage, /class="product-pagination"/);

  const twoPages = createProductGrid({ items: products, totalPages: 2, pageSize: 10, serverPaginated: true, onPageChange: "changePage" });
  assert.match(twoPages, /data-page-btn="2"/);
  assert.doesNotMatch(twoPages, /data-page-btn="3"/);

  const manyPages = createProductGrid({ items: products, page: 20, totalPages: 40, pageSize: 10, serverPaginated: true, onPageChange: "changePage" });
  assert.match(manyPages, /data-page-btn="1"/);
  assert.match(manyPages, /data-page-btn="19"/);
  assert.match(manyPages, /data-page-btn="20"/);
  assert.match(manyPages, /data-page-btn="21"/);
  assert.match(manyPages, /data-page-btn="40"/);
  assert.doesNotMatch(manyPages, /data-page-btn="2"/);

  assert.deepEqual(createProductPaginationModel({ page: 1, limit: 10, totalItems: 7, totalPages: 7 }, 7), {
    page: 1, pageSize: 10, totalItems: 7, totalPages: 1, hasPreviousPage: false, hasNextPage: false
  });
  assert.deepEqual(createProductPaginationModel({ page: 4, limit: 10, totalItems: 21, totalPages: 99 }, 10), {
    page: 3, pageSize: 10, totalItems: 21, totalPages: 3, hasPreviousPage: true, hasNextPage: false
  });
  assert.equal(createProductPaginationModel({ page: 1, limit: 10, totalItems: 0, totalPages: 7 }, 0).totalPages, 1);
});

test("homepage flash sale pagination renders products on every page", async () => {
  const context = await browser.newContext({ viewport: { width: 1584, height: 1000 } });
  try {
    const products = Array.from({ length: 7 }, (_, index) => ({
      id: index + 1,
      name: `Sản phẩm sale ${index + 1}`,
      categoryName: "Thời trang",
      price: 200000,
      salePrice: 150000,
      stock: 8,
      sold: index + 1,
      ratingAverage: null,
      ratingCount: 0
    }));
    await context.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/products")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { products, pagination: { page: 1, limit: 20, totalItems: products.length, totalPages: 1 } } })
        });
      }
      if (url.pathname.endsWith("/categories")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { categories: [], pagination: { page: 1, totalItems: 0, totalPages: 1 } } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });

    const page = await context.newPage();
    await page.goto(`${server.baseUrl}/customer/index.html#home`, { waitUntil: "domcontentloaded" });
    const saleGrid = page.locator("#promotion [data-product-grid]");
    await saleGrid.locator(".product-card").nth(4).waitFor({ state: "visible" });
    assert.equal(await saleGrid.locator(".product-card").count(), 5);
    const firstPageProducts = await saleGrid.locator(".product-card").allTextContents();

    await page.locator("#promotion .product-pagination .product-page-btn").nth(2).click();
    await page.locator("#promotion .product-pagination [aria-current='page']").filter({ hasText: "2" }).waitFor({ state: "visible" });
    assert.equal(await saleGrid.locator(".product-card").count(), 2);
    const secondPageProducts = await saleGrid.locator(".product-card").allTextContents();
    assert.ok(secondPageProducts.every((product) => !firstPageProducts.includes(product)), "page two must show products outside page one");

    await page.locator("#promotion .product-pagination .product-page-btn").nth(1).click();
    await page.locator("#promotion .product-pagination [aria-current='page']").filter({ hasText: "1" }).waitFor({ state: "visible" });
    assert.equal(await saleGrid.locator(".product-card").count(), 5);
  } finally {
    await context.close();
  }
});

test("customer Flash Sale page lists active campaigns and loads eligible products on demand", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const campaign = { id: 7, name: "Weekend Edit", discountType: "percentage", discountValue: 15, startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 60 * 60_000).toISOString(), quantityLimit: 20, soldQuantity: 4, rules: [{ productId: 1, categoryId: null, brandName: null, variantId: null }] };
    await context.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/promotions/flash-sales/7/products")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { items: [{ id: 1, name: "Weekend Jacket", price: 200000, salePrice: null, stock: 5, sold: 2, categoryId: 3, categoryName: "Outerwear", thumbnailUrl: "", variantCount: 0 }], pagination: { page: 1, limit: 24, totalItems: 1, totalPages: 1 } } }) });
      if (url.pathname.endsWith("/promotions/flash-sales")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { campaigns: [campaign] } }) });
      if (url.pathname.endsWith("/products")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { products: [], pagination: { page: 1, totalItems: 0, totalPages: 1 } } }) });
      if (url.pathname.endsWith("/categories")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { categories: [], pagination: { page: 1, totalItems: 0, totalPages: 1 } } }) });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });
    const page = await context.newPage();
    await page.goto(`${server.baseUrl}/customer/#flash-sales`, { waitUntil: "domcontentloaded" });
    await page.getByText("Weekend Edit", { exact: true }).waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-sale-campaign]").count(), 1);
    assert.equal(await page.locator("[data-sale-products] .product-card").count(), 0, "eligible products load only when the campaign opens");
    await page.locator("[data-sale-campaign] summary").click();
    await page.getByText("Weekend Jacket", { exact: true }).waitFor({ state: "visible" });
    assert.match(await page.locator("[data-sale-products]").innerText(), /170/);
  } finally {
    await context.close();
  }
});

test("admin product pagination follows filtered product metadata", async () => {
  assert.deepEqual(createProductPaginationModel({ page: 1, limit: 10, totalItems: 8, totalPages: 5 }, 8), {
    page: 1, pageSize: 10, totalItems: 8, totalPages: 1, hasPreviousPage: false, hasNextPage: false
  });
  assert.deepEqual(createProductPaginationModel({ page: 5, limit: 10, totalItems: 21, totalPages: 5 }, 10), {
    page: 3, pageSize: 10, totalItems: 21, totalPages: 3, hasPreviousPage: true, hasNextPage: false
  });
});

test("a fresh cached customer cart appears immediately without a redundant revalidation", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let cartReads = 0;
  try {
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "mock-access-token");
      localStorage.setItem("fashion-customer-session-access-token", "mock-session-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 77, fullName: "Mock Customer" }));
      localStorage.setItem("fashion_auth_session", "true");
    });
    const page = await context.newPage();
    await page.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/cart") && route.request().method() === "GET") {
        cartReads += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { cart: { items: [{ id: 31, productName: "Áo mock trong giỏ", quantity: 2, unitPrice: 100000, totalPrice: 200000, isSelected: true }], totalQuantity: 2, subtotal: 200000 } } })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });
    await page.goto(`${server.baseUrl}/customer/#cart`, { waitUntil: "domcontentloaded", timeout: 7000 });
    await page.locator(".customer-cart-item:not(.customer-cart-skeleton-item)").waitFor({ timeout: 7000 });
    assert.equal(cartReads, 1);

    await page.evaluate(() => { window.location.hash = "#home"; });
    await page.waitForFunction(() => location.hash === "#home");
    await page.evaluate(() => { window.location.hash = "#cart"; });
    await page.locator(".customer-cart-item:not(.customer-cart-skeleton-item)").waitFor({ state: "visible", timeout: 500 });
    assert.match(await page.locator(".customer-cart-item").innerText(), /Áo mock trong giỏ/);
    assert.equal(await page.locator(".customer-cart-empty-state").count(), 0);
    assert.equal(cartReads, 1, "a fresh cached cart does not trigger an unnecessary GET");
  } finally {
    await context.close();
  }
});

test("a delayed cart response from a previous account cannot replace the current account cache", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let cartReads = 0;
  let resolveInitialCart;
  const initialCartRead = new Promise((resolve) => { resolveInitialCart = resolve; });
  try {
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "mock-access-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 77, fullName: "First Customer" }));
    });
    const page = await context.newPage();
    await page.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/cart") && route.request().method() === "GET") {
        cartReads += 1;
        if (cartReads === 1) {
          resolveInitialCart();
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } }) });
        }
        if (cartReads === 2) await new Promise((resolve) => setTimeout(resolve, 500));
        const name = cartReads === 2 ? "Giỏ cũ tài khoản 77" : "Giỏ mới tài khoản 88";
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { cart: { items: [{ id: cartReads, productName: name, quantity: 1, isSelected: true }], totalQuantity: 1, subtotal: 100000 } } })
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    });
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await initialCartRead;
    await page.waitForTimeout(50);
    const result = await page.evaluate(async () => {
      const moduleUrl = new URL("./assets/js/customer-cart.js?v=20261206-mix-match-v1", location.href);
      const { customerCart } = await import(moduleUrl.href);
      const oldAccountRequest = customerCart.load();
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 88, fullName: "Second Customer" }));
      const currentAccountCart = await customerCart.load();
      const oldAccountCart = await oldAccountRequest;
      return {
        currentName: currentAccountCart.items[0]?.productName,
        staleItemCount: oldAccountCart.items.length,
        cachedName: customerCart.getCachedCart()?.items[0]?.productName
      };
    });
    assert.equal(cartReads, 3);
    assert.deepEqual(result, { currentName: "Giỏ mới tài khoản 88", staleItemCount: 0, cachedName: "Giỏ mới tài khoản 88" });
  } finally {
    await context.close();
  }
});

test("mobile chatbot avoids auto-focus, iOS input zoom, and keyboard overlap", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const sentMessages = [];
  try {
    await page.addInitScript(() => {
      sessionStorage.setItem("newsletterPopupClosed", "true");
      const viewport = new EventTarget();
      Object.defineProperties(viewport, {
        height: { configurable: true, writable: true, value: window.innerHeight },
        offsetTop: { configurable: true, writable: true, value: 0 },
        width: { configurable: true, writable: true, value: window.innerWidth },
        scale: { configurable: true, writable: true, value: 1 }
      });
      Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
      window.__testVisualViewport = viewport;
    });
    await page.route("https://nl-store.onrender.com/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/security/csrf-token")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
      if (url.pathname.endsWith("/chatbot/message/stream")) {
        sentMessages.push(JSON.parse(route.request().postData() || "{}").message);
        const events = [
          ["delta", { text: "Phản hồi kiểm thử" }],
          ["final", { products: [], orders: [], vouchers: [], suggestions: [], handoffAvailable: false, aiUsed: false, model: null }]
        ];
        const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
        return route.fulfill({ status: 200, contentType: "text/event-stream; charset=utf-8", body });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { products: [], categories: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 0 } } })
      });
    });
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const toggle = page.locator("[data-chatbot-toggle]");
    await toggle.waitFor({ state: "visible" });
    await toggle.click();

    const input = page.locator("[data-chatbot-input]");
    const initial = await page.evaluate(() => ({
      focused: document.activeElement === document.querySelector("[data-chatbot-input]"),
      fontSize: getComputedStyle(document.querySelector("[data-chatbot-input]")).fontSize,
      panel: (() => { const rect = document.querySelector(".nl-chatbot-panel").getBoundingClientRect(); return { top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width }; })()
    }));
    assert.equal(initial.focused, false);
    assert.equal(initial.fontSize, "16px");
    assert.ok(initial.panel.top >= 0 && initial.panel.right <= 390 && initial.panel.bottom <= 844);

    await page.locator("[data-chatbot-close]").click();
    for (const selector of ["[data-page-btn]", "[data-add-to-cart]", "[data-buy-now]", "[data-checkout-submit]"]) {
      const attribute = selector.slice(1, -1);
      await page.evaluate((dataAttribute) => {
        const action = document.createElement("button");
        action.setAttribute(dataAttribute, "test");
        action.style.cssText = "position:fixed;right:0;bottom:0;width:110px;height:90px";
        document.body.append(action);
        window.dispatchEvent(new Event("scroll"));
      }, attribute);
      await page.locator("[data-nl-chatbot].is-over-action").waitFor({ state: "attached" });
      assert.equal(await toggle.evaluate((element) => getComputedStyle(element).visibility), "hidden", `chatbot must move away from ${selector}`);
      await page.locator(selector).last().evaluate((element) => element.remove());
      await page.locator("[data-nl-chatbot].is-over-action").waitFor({ state: "detached" });
    }
    await toggle.click();

    for (let index = 0; index < 5; index += 1) {
      await input.fill(`Câu hỏi kiểm thử số ${index + 1} về sản phẩm và kích thước`);
      await page.locator("[data-chatbot-send]").click();
      await page.waitForFunction((expected) => [...document.querySelectorAll(".nl-chatbot-message.is-bot .nl-chatbot-text")].filter((element) => element.innerText.includes("Phản hồi kiểm thử")).length >= expected, index + 1, { timeout: 4000 });
      await page.waitForFunction(() => !document.querySelector("[data-chatbot-send]").disabled, null, { timeout: 4000 });
    }
    assert.equal(sentMessages.length, 5);
    assert.equal(await input.inputValue(), "");
    assert.equal(await page.locator("[data-chatbot-send]").isDisabled(), false);
    const messageScroll = await page.locator("[data-chatbot-messages]").evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
    assert.ok(messageScroll.scrollHeight > messageScroll.clientHeight, `chat transcript should scroll within its panel: ${JSON.stringify(messageScroll)}`);

    await input.focus();
    await page.evaluate(() => {
      window.__testVisualViewport.offsetTop = 12;
      window.__testVisualViewport.height = 300;
      window.__testVisualViewport.dispatchEvent(new Event("resize"));
    });
    await page.locator("[data-nl-chatbot].is-keyboard-open").waitFor();
    const keyboardPanel = await page.locator(".nl-chatbot-panel").boundingBox();
    const keyboardControls = await page.evaluate(() => {
      const rect = (selector) => {
        const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect();
        return { top, bottom, left, right };
      };
      const root = document.querySelector("[data-nl-chatbot]");
      return {
        visualHeight: getComputedStyle(root).getPropertyValue("--nl-chatbot-visual-height").trim(),
        visualOffset: getComputedStyle(root).getPropertyValue("--nl-chatbot-visual-offset").trim(),
        keyboardGap: getComputedStyle(root).getPropertyValue("--nl-chatbot-keyboard-gap").trim(),
        close: rect("[data-chatbot-close]"), input: rect("[data-chatbot-input]"), send: rect("[data-chatbot-send]"),
        messagesOverflow: getComputedStyle(document.querySelector("[data-chatbot-messages]")).overflowY
      };
    });
    assert.ok(keyboardPanel.y >= 12 && keyboardPanel.y + keyboardPanel.height <= 312, `chat panel must fit within the simulated visual viewport: ${JSON.stringify(keyboardPanel)}`);
    assert.deepEqual([keyboardControls.visualHeight, keyboardControls.visualOffset, keyboardControls.keyboardGap], ["300px", "12px", "532px"]);
    assert.ok([keyboardControls.close, keyboardControls.input, keyboardControls.send].every((rect) => rect.top >= 12 && rect.bottom <= 312), `chat controls must remain visible: ${JSON.stringify(keyboardControls)}`);
    assert.equal(keyboardControls.messagesOverflow, "auto");

    await page.evaluate(() => {
      window.__testVisualViewport.offsetTop = 0;
      window.__testVisualViewport.height = window.innerHeight;
      window.__testVisualViewport.dispatchEvent(new Event("resize"));
    });
    await page.locator("[data-nl-chatbot].is-keyboard-open").waitFor({ state: "detached" });
    const restoredViewport = await page.evaluate(() => {
      const root = document.querySelector("[data-nl-chatbot]");
      return [
        getComputedStyle(root).getPropertyValue("--nl-chatbot-visual-height").trim(),
        getComputedStyle(root).getPropertyValue("--nl-chatbot-visual-offset").trim(),
        getComputedStyle(root).getPropertyValue("--nl-chatbot-keyboard-gap").trim()
      ];
    });
    assert.deepEqual(restoredViewport, ["844px", "0px", "0px"]);
    await input.blur();
    await page.locator("[data-chatbot-close]").click();
    assert.equal(await page.locator("[data-nl-chatbot]").evaluate((element) => element.classList.contains("is-open")), false);
  } finally {
    await page.close();
  }
});

test("chatbot product cards show grounded variants and refresh price and stock on selection", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => sessionStorage.setItem("newsletterPopupClosed", "true"));
    await page.route("https://nl-store.onrender.com/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/security/csrf-token")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
      if (url.pathname.endsWith("/chatbot/message/stream")) {
        const events = [
          ["delta", { text: "Mình tìm thấy áo thun phù hợp." }],
          ["final", {
            products: [{
              id: 501, name: "Áo thun nam basic", price: 150000, finalPrice: 150000, stock: 2,
              thumbnailUrl: "/uploads/test-shirt.webp", hasVariants: true,
              variants: [{ id: 901, sku: "SHIRT-WHITE-M", color: "Trắng", size: "M", finalPrice: 125000, stock: 2, status: "active" }]
            }],
            orders: [], vouchers: [], suggestions: [], handoffAvailable: false, aiUsed: false, model: null
          }]
        ];
        const body = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
        return route.fulfill({ status: 200, contentType: "text/event-stream; charset=utf-8", body });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { token: "test-csrf" } }) });
    });
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-chatbot-toggle]").click();
    await page.locator("[data-chatbot-input]").fill("Tìm áo thun màu trắng");
    await page.locator("[data-chatbot-send]").click();
    await page.locator(".nl-chatbot-product").waitFor({ state: "visible" });

    const card = page.locator(".nl-chatbot-product");
    assert.match(await card.innerText(), /Áo thun nam basic/);
    assert.match(await card.innerText(), /125\.000/);
    assert.match(await card.innerText(), /còn 2/);
    assert.equal(await card.locator("a.nl-chatbot-try-on").getAttribute("href"), "#mix-match?products=501");
    await card.locator("select[data-chatbot-variant]").selectOption("901");
    assert.match(await card.locator(".nl-chatbot-product-price").innerText(), /125\.000.*Còn 2/);
    assert.equal(await card.locator("button[data-chatbot-add-cart]").count(), 1);
  } finally {
    await context.close();
  }
});

test("mobile checkout summary follows the shipping and payment form", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await context.addInitScript(() => {
      localStorage.setItem("fashion-customer-access-token", "mock-access-token");
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 78, fullName: "QA Customer", email: "qa@example.invalid" }));
    });
    const page = await context.newPage();
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const cart = { items: [{ id: 1, productId: 1, productName: "Áo thử nghiệm", quantity: 1, unitPrice: 100000, totalPrice: 100000, isSelected: true, variantStock: 5 }], totalQuantity: 1, subtotal: 100000 };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: url.pathname.endsWith("/cart") ? { cart } : {} }) });
    });
    await page.route("https://www.google.com/**", (route) => route.abort());
    await page.goto(`${server.baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-payment-group]").waitFor({ state: "visible" });
    const mobile = await page.evaluate(() => {
      const form = document.querySelector(".customer-checkout-form-card");
      const delivery = form.querySelector(":scope > .customer-checkout-section-title");
      const payment = form.querySelector("[data-checkout-payment-group]");
      const summary = document.querySelector(".customer-checkout-summary-card");
      const total = summary.querySelector(".customer-checkout-total");
      const submit = summary.querySelector("[data-checkout-submit]");
      const top = (element) => element.getBoundingClientRect().top;
      return { delivery: top(delivery), payment: top(payment), paymentBottom: payment.getBoundingClientRect().bottom, summary: top(summary), total: top(total), submit: top(submit) };
    });
    assert.ok(mobile.delivery < mobile.payment && mobile.paymentBottom <= mobile.summary, `shipping and payment must precede the order summary: ${JSON.stringify(mobile)}`);
    assert.ok(mobile.summary < mobile.total && mobile.total < mobile.submit, `summary must precede total and submit: ${JSON.stringify(mobile)}`);

    await page.setViewportSize({ width: 1440, height: 1000 });
    const desktop = await page.evaluate(() => {
      const form = document.querySelector(".customer-checkout-form-card").getBoundingClientRect();
      const summary = document.querySelector(".customer-checkout-summary-card").getBoundingClientRect();
      return { formX: form.x, summaryX: summary.x, formTop: form.top, summaryTop: summary.top, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
    });
    assert.ok(desktop.formX < desktop.summaryX && Math.abs(desktop.formTop - desktop.summaryTop) < 20, `desktop checkout columns should remain side by side: ${JSON.stringify(desktop)}`);
    assert.ok(desktop.scrollWidth <= desktop.clientWidth + 1);
  } finally {
    await context.close();
  }
});

test("mobile payment QR dialog can scroll while keeping its close control sticky", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  try {
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const result = await page.evaluate(() => {
      const modal = document.createElement("div"); modal.className = "customer-payment-result-modal customer-checkout-modal";
      const close = document.createElement("button"); close.className = "customer-payment-modal-close";
      const content = document.createElement("div"); content.style.height = "1000px"; modal.append(close, content); document.body.append(modal);
      const style = getComputedStyle(modal);
      const overflowY = style.overflowY;
      const closePosition = getComputedStyle(close).position;
      const initialTop = close.getBoundingClientRect().top;
      modal.scrollTop = 500;
      const closeRect = close.getBoundingClientRect();
      const modalRect = modal.getBoundingClientRect();
      close.addEventListener("click", () => modal.remove());
      close.click();
      return {
        modalHeight: modalRect.height,
        overflowY,
        closePosition,
        initialTop,
        closeTopAfterScroll: closeRect.top,
        modalTop: modalRect.top,
        modalBottom: modalRect.bottom,
        closeVisibleAfterScroll: closeRect.top >= modalRect.top - 1 && closeRect.bottom <= modalRect.bottom + 1,
        closeActionWorks: !modal.isConnected
      };
    });
    assert.ok(result.modalHeight <= 640, `payment modal must stay within the mobile viewport: ${result.modalHeight}px`);
    assert.equal(result.overflowY, "auto");
    assert.equal(result.closePosition, "sticky");
    assert.ok(result.closeVisibleAfterScroll, `close action should stay in the scrolled modal viewport: ${JSON.stringify(result)}`);
    assert.equal(result.closeActionWorks, true);
  } finally {
    await page.close();
  }
});

test("admin product filters fit mobile width and wide table scrolls inside its container", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
  try {
    await page.goto(`${server.baseUrl}/admin/`, { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ url: `${server.baseUrl}/admin/products/products.css` });
    await page.evaluate(() => {
      document.body.innerHTML = `<section class="admin-products-page"><header class="admin-products-hero"><div><h1>Quản lý sản phẩm</h1><p>Quản lý giá bán và tồn kho</p></div><button>Thêm sản phẩm</button></header><form class="admin-product-filters"><label><span>Tìm kiếm</span><input></label><label><span>Danh mục</span><select><option>Tất cả</option></select></label></form><article class="admin-product-card"><div class="admin-product-table-wrap"><table class="admin-product-table"><tbody><tr><td>${"Sản phẩm ".repeat(80)}</td></tr></tbody></table></div></article></section>`;
    });
    const measurements = await page.evaluate(() => {
      const wrap = document.querySelector(".admin-product-table-wrap");
      const input = document.querySelector(".admin-product-filters input");
      return { pageWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, tableClient: wrap.clientWidth, tableScroll: wrap.scrollWidth, inputRight: input.getBoundingClientRect().right };
    });
    assert.ok(measurements.pageWidth <= measurements.clientWidth + 1);
    assert.ok(measurements.tableScroll > measurements.tableClient);
    assert.ok(measurements.inputRight <= 320);
  } finally {
    await page.close();
  }
});

test("customer mobile header remains compact, fits, and keeps its menu usable", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let desktop;
  try {
    await page.route("https://nl-store.onrender.com/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: {} })
    }));
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.locator(".customer-header").waitFor();
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await page.evaluate(() => {
        const header = document.querySelector(".customer-header").getBoundingClientRect();
        return { height: header.height, right: header.right, pageWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
      });
      assert.ok(bounds.height <= 108, `mobile header is too tall at ${width}px: ${bounds.height}px`);
      assert.ok(bounds.right <= width && bounds.pageWidth <= bounds.clientWidth + 1, `header overflows at ${width}px`);
    }
    const menuButton = page.locator("[data-customer-menu-toggle]");
    await menuButton.click();
    assert.equal(await page.locator("[data-customer-nav]").evaluate((element) => getComputedStyle(element).display), "flex");
    await page.close();

    desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await desktop.route("https://nl-store.onrender.com/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: {} })
    }));
    await desktop.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    for (const width of [1024, 1280, 1440]) {
      await desktop.setViewportSize({ width, height: 900 });
      const desktopHeader = await desktop.evaluate(() => ({
        height: document.querySelector(".customer-header").getBoundingClientRect().height,
        navDisplay: getComputedStyle(document.querySelector("[data-customer-nav]")).display,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        items: [...document.querySelectorAll(".customer-header-inner > *, .header-actions")].map((element) => ({
          className: element.className?.baseVal || element.className,
          width: Math.round(element.getBoundingClientRect().width),
          height: Math.round(element.getBoundingClientRect().height),
          top: Math.round(element.getBoundingClientRect().top)
        }))
      }));
      assert.ok(desktopHeader.height <= 90, `desktop header height changed unexpectedly at ${width}px: ${JSON.stringify(desktopHeader)}`);
      assert.equal(desktopHeader.navDisplay, "flex");
      assert.ok(desktopHeader.scrollWidth <= desktopHeader.clientWidth + 1, `header overflows at ${width}px`);
    }

    const accountMenu = await desktop.evaluate(async () => {
      const { createCustomerHeader, initCustomerHeader } = await import(new URL("./components/header/header.js?v=20261203-header-refresh-v1", location.href).href);
      const root = document.createElement("div");
      root.style.cssText = "position:fixed;top:90px;right:12px;z-index:9999";
      root.innerHTML = createCustomerHeader({ id: 71, name: "Minh bình thường" }, { items: [], totalQuantity: 0 });
      document.body.append(root);
      initCustomerHeader(root, { onLogout() {} });
      const toggle = root.querySelector("[data-popover-toggle='user']");
      toggle.click();
      const popover = root.querySelector("[data-popover='user']");
      const result = {
        expanded: toggle.getAttribute("aria-expanded"),
        display: getComputedStyle(popover).display,
        borderRadius: getComputedStyle(popover).borderRadius,
        name: popover.querySelector(".user-popover-identity strong")?.textContent,
        links: [...popover.querySelectorAll(".user-popover-link-copy strong")].map((item) => item.textContent)
      };
      root.remove();
      return result;
    });
    assert.deepEqual(accountMenu, {
      expanded: "true",
      display: "grid",
      borderRadius: "20px",
      name: "Minh bình thường",
      links: ["Hồ sơ", "Đơn hàng", "Đăng xuất"]
    });
  } finally {
    await page.close().catch(() => {});
    await desktop?.close();
  }
});
