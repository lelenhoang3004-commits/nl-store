import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createProductGrid } from "../customer/components/product-grid/product-grid.js";
import { createProductPaginationModel } from "../admin/products/pagination.js";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let server;

before(async () => {
  server = await startFrontendTestServer();
  const candidates = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean);
  const executablePath = candidates.find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

test("product pagination follows result totals and stays compact", () => {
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

test("admin product pagination follows filtered product metadata", async () => {
  assert.deepEqual(createProductPaginationModel({ page: 1, limit: 10, totalItems: 8, totalPages: 5 }, 8), {
    page: 1, pageSize: 10, totalItems: 8, totalPages: 1, hasPreviousPage: false, hasNextPage: false
  });
  assert.deepEqual(createProductPaginationModel({ page: 5, limit: 10, totalItems: 21, totalPages: 5 }, 10), {
    page: 3, pageSize: 10, totalItems: 21, totalPages: 3, hasPreviousPage: true, hasNextPage: false
  });
});

test("mobile chatbot avoids auto-focus, iOS input zoom, and keyboard overlap", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.route("https://nl-store.onrender.com/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { products: [], categories: [], pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 0 } } })
    }));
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
    await page.evaluate(() => {
      const action = document.createElement("button");
      action.dataset.checkoutSubmit = "";
      action.style.cssText = "position:fixed;right:0;bottom:0;width:110px;height:90px";
      document.body.append(action);
      window.dispatchEvent(new Event("scroll"));
    });
    await page.locator("[data-nl-chatbot].is-over-action").waitFor({ state: "attached" });
    assert.equal(await toggle.evaluate((element) => getComputedStyle(element).visibility), "hidden");
    await page.locator("[data-checkout-submit]").evaluate((element) => element.remove());
    await page.locator("[data-nl-chatbot].is-over-action").waitFor({ state: "detached" });
    await toggle.click();

    await input.focus();
    await page.evaluate(() => {
      const root = document.querySelector("[data-nl-chatbot]");
      root.style.setProperty("--nl-chatbot-visual-height", "300px");
      root.style.setProperty("--nl-chatbot-visual-offset", "0px");
      root.style.setProperty("--nl-chatbot-keyboard-gap", "544px");
      root.classList.add("is-keyboard-open");
    });
    const keyboardPanel = await page.locator(".nl-chatbot-panel").boundingBox();
    assert.ok(keyboardPanel.y >= 0 && keyboardPanel.y + keyboardPanel.height <= 300, `chat panel must fit above the simulated keyboard: ${JSON.stringify(keyboardPanel)}`);
  } finally {
    await page.close();
  }
});

test("mobile checkout summary follows the shipping and payment form", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const order = await page.evaluate(() => {
      const layout = document.createElement("div");
      layout.className = "customer-checkout-layout";
      const form = document.createElement("div"); form.className = "customer-checkout-form-card";
      const summary = document.createElement("aside"); summary.className = "customer-checkout-summary-card";
      layout.append(form, summary); document.body.append(layout);
      return { form: getComputedStyle(form).order, summary: getComputedStyle(summary).order };
    });
    assert.ok(Number(order.summary) >= Number(order.form));
  } finally {
    await page.close();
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
      return { maxHeight: parseFloat(style.maxHeight), overflowY: style.overflowY, closePosition: getComputedStyle(close).position };
    });
    assert.ok(result.maxHeight <= 640);
    assert.equal(result.overflowY, "auto");
    assert.equal(result.closePosition, "sticky");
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
