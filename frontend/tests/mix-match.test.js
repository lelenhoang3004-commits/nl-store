import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
let browser;
let frontendServer;

before(async () => {
  frontendServer = await startFrontendTestServer();
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});

after(async () => {
  await browser?.close();
  await frontendServer?.close();
});

test("Mix & Match uses the live catalog, lets customers choose a variant, and adds one atomic bundle", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "mix-match-test-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 901, fullName: "Test customer" }));
  });
  const page = await context.newPage();
  const bundleRequests = [];
  await page.route("https://nl-store.onrender.com/uploads/**", async (route) => route.fulfill({
    status: 200,
    contentType: "image/svg+xml",
    body: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><rect width=\"20\" height=\"20\" fill=\"#7c91ca\"/></svg>"
  }));
  const product = {
    id: 912,
    name: "Áo thun phối đồ",
    sku: "MIX-912",
    brand: "N&L",
    categoryName: "Áo",
    status: "active",
    price: 250000,
    salePrice: null,
    stock: 3,
    thumbnailUrl: "/uploads/images/mix-match-product.png",
    variants: [
      { id: 9121, sku: "MIX-912-M", size: "M", color: "Đen", price: 250000, stock: 2, status: "active" },
      { id: 9122, sku: "MIX-912-L", size: "L", color: "Xanh navy", price: 240000, stock: 1, status: "active" }
    ]
  };
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/products") && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products: [product], pagination: { page: 1, totalPages: 1, totalItems: 1 } } }) });
    }
    if (url.pathname.endsWith("/cms") && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { items: [] } }) });
    }
    if (url.pathname.endsWith("/cart/items/bundle") && request.method() === "POST") {
      bundleRequests.push(JSON.parse(request.postData() || "{}"));
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: { cart: { items: [{ id: 1, productId: 912, variantId: 9121, quantity: 1 }], totalQuantity: 1, subtotal: 250000 } } }) });
    }
    if (url.pathname.endsWith("/cart") && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: { items: [], totalQuantity: 0, subtotal: 0 } } }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });

  try {
    page.setDefaultTimeout(6000);
    await page.goto(`${frontendServer.baseUrl}/customer/#mix-match`, { waitUntil: "domcontentloaded" });
    assert.equal(await page.locator("[data-mix-gender='male']").getAttribute("aria-pressed"), "true");
    const modelBounds = await page.locator("[data-mix-mannequin] svg").boundingBox();
    assert.ok(modelBounds?.height > 300, "the fitting room should show a full-body mannequin");
    const catalogImage = page.locator(".mix-product-image img").first();
    const imageSource = await catalogImage.evaluate((image) => image.dataset.productImageSrc || image.src);
    assert.equal(imageSource, "https://nl-store.onrender.com/uploads/images/mix-match-product.png");
    await catalogImage.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const image = document.querySelector(".mix-product-image img");
      return image?.complete && image.naturalWidth > 0;
    });
    await page.locator("[data-mix-gender='female']").click();
    assert.equal(await page.locator("[data-mix-gender='female']").getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("[data-mix-mannequin]").getAttribute("data-mix-mannequin"), "female");
    await page.locator("[data-mix-gender='male']").click();
    await page.getByRole("heading", { name: "Phòng phối đồ" }).waitFor({ state: "visible" });
    await page.locator("[data-mix-add='912']").click();
    const variantSelect = page.locator("[data-mix-variant]");
    await variantSelect.waitFor({ state: "visible" });
    await variantSelect.selectOption("9121");
    assert.match(await page.locator("[data-mix-total]").textContent(), /250\.000/);
    await page.locator("[data-mix-save]").click();
    await page.locator("[data-mix-cart]").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-mix-cart]").length === 1 && document.querySelector("[data-mix-cart]").textContent.includes("Thêm trọn bộ"));
    assert.equal(bundleRequests.length, 1);
    assert.deepEqual(bundleRequests[0].items, [{ productId: 912, variantId: 9121, size: "M", color: "Đen", quantity: 1 }]);
    assert.equal(await page.locator("[data-mix-saved-select] option").count(), 2);
  } finally {
    await context.close();
  }
});
