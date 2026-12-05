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
    name: "Áo sơ mi nữ công sở",
    sku: "MIX-912",
    brand: "N&L",
    categoryName: "Áo nữ",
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
  const jacket = { id: 913, name: "Áo khoác denim", sku: "MIX-913", brand: "N&L", categoryName: "Áo khoác", status: "active", price: 320000, salePrice: null, stock: 4, thumbnailUrl: "/uploads/images/mix-match-product.png", variants: [] };
  const jeans = {
    id: 914, name: "Quần jean", sku: "MIX-914", brand: "N&L", categoryName: "Quần nam", status: "active", price: 350000, salePrice: null, stock: 0, thumbnailUrl: "/uploads/images/mix-match-product.png",
    variants: [
      { id: 9141, sku: "MIX-914-M", size: "M", color: "Xanh dương", price: 350000, stock: 2, status: "active" },
      { id: 9142, sku: "MIX-914-L", size: "L", color: "Đen", price: 365000, stock: 1, status: "active" }
    ]
  };
  const sneakers = { id: 915, name: "Giày sneaker", sku: "MIX-915", brand: "N&L", categoryName: "Giày dép", status: "active", price: 450000, salePrice: null, stock: 5, thumbnailUrl: "/uploads/images/mix-match-product.png", variants: [] };
  const hoodie = {
    id: 917, name: "Áo hoodie", sku: "MIX-917", brand: "N&L", categoryName: "Áo nam", status: "active", price: 210000, salePrice: null, stock: 0, thumbnailUrl: "/uploads/images/mix-match-product.png",
    variants: [
      { id: 9171, sku: "MIX-917-M", size: "M", color: "Be", colorCode: "#c9b58e", price: 210000, stock: 3, status: "active" },
      { id: 9172, sku: "MIX-917-L", size: "L", color: "Xanh navy", colorCode: "#24365e", price: 215000, stock: 2, status: "active" }
    ]
  };
  const cap = { id: 918, name: "Mũ lưỡi trai", sku: "MIX-918", brand: "N&L", categoryName: "Phụ kiện", status: "active", price: 99000, salePrice: null, stock: 2, thumbnailUrl: "/uploads/images/mix-match-product.png", variants: [] };
  const products = [product, jacket, jeans, sneakers, hoodie, cap];
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const productMatch = url.pathname.match(/\/products\/(\d+)$/);
    if (productMatch && request.method() === "GET") {
      const found = products.find((item) => item.id === Number(productMatch[1]));
      return route.fulfill({ status: found ? 200 : 404, contentType: "application/json", body: JSON.stringify({ data: { product: found || null } }) });
    }
    if (url.pathname.endsWith("/products") && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products, pagination: { page: 1, totalPages: 1, totalItems: products.length } } }) });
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
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the fitting room should fit a phone viewport without horizontal page overflow");
    const modelBounds = await page.locator("[data-mix-mannequin] svg.mix-mannequin-svg").boundingBox();
    assert.ok(modelBounds?.height > 300, "the fitting room should show a full-body mannequin");
    const mannequinSprite = await page.locator(".mix-mannequin-photo image").getAttribute("href");
    assert.match(mannequinSprite || "", /\/assets\/images\/mix-match-models-v1\.png$/);
    assert.equal(await page.evaluate(async (source) => (await fetch(source)).ok, mannequinSprite), true, "the realistic model sprite is served with the customer app");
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
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-garment-style"), "long-sleeve");
    assert.equal(await page.locator(".mix-top-photo").count(), 1, "the selected product image is cropped onto the torso");
    assert.equal(await page.locator(".mix-top-photo").getAttribute("y"), "-193.3", "the shirt crop starts below the source photo's collar");
    await page.locator("[data-mix-add='918']").click();
    const capBounds = await page.locator("#mix-product-photo-918 path").evaluate((path) => {
      const { x, y, width, height } = path.getBBox();
      return { x, y, width, height };
    });
    assert.ok(capBounds.y < 20 && capBounds.y + capBounds.height < 55, "a cap sits on the hairline without covering the eyes");
    assert.equal(await page.locator(".mix-hat-photo").count(), 1, "the selected cap image is masked to its silhouette");
    await page.locator("[data-mix-gender='female']").click();
    assert.equal(await page.locator(".mix-hat-photo").evaluate((image) => image.parentElement.getAttribute("transform")), "translate(0 20)", "the cap aligns to the female model's hairline");
    await page.locator("[data-mix-remove='1']").click();
    await page.locator("[data-mix-gender='male']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-color"), "#293447");
    await variantSelect.selectOption("9122");
    assert.match(await page.locator("[data-mix-total]").textContent(), /240\.000/);
    await page.locator("[data-mix-add='913']").click();
    assert.deepEqual(await page.locator("[data-mix-outfit-layer]").evaluateAll((layers) => layers.map((layer) => layer.dataset.mixOutfitLayer)), ["top", "outer"]);
    await page.locator("[data-mix-add='917']").click();
    assert.equal(await page.locator("[data-mix-item-count]").textContent(), "2 món", "a new top replaces the top already worn");
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-product-id"), "917");
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-garment-style"), "long-sleeve");
    await page.locator("[data-mix-variant][data-index='0']").selectOption("9172");
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-color"), "#24365e");
    assert.match(await page.locator("[data-mix-total]").textContent(), /535\.000/);
    await page.locator("[data-mix-replace='1']").click();
    await page.locator("[data-mix-add='914']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='bottom']").count(), 1, "the replace action can change the selected garment slot");
    assert.equal(await page.locator("[data-mix-item-count]").textContent(), "2 món");
    await page.evaluate(() => {
      const source = document.querySelector("[data-mix-product][data-product-id='915']");
      const target = document.querySelector("[data-mix-mannequin]");
      const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
      target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      source.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
    });
    assert.equal(await page.locator("[data-mix-outfit-layer='shoes']").count(), 1, "dragging a catalog item onto the mannequin dresses the model");
    assert.match(await page.locator("[data-mix-total]").textContent(), /1\.015\.000/);
    await page.locator("[data-mix-remove='2']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='shoes']").count(), 0, "removing a worn item removes its mannequin layer");
    assert.match(await page.locator("[data-mix-total]").textContent(), /565\.000/);
    await page.locator("[data-mix-save]").click();
    await page.locator("[data-mix-cart]").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-mix-cart]").length === 1 && document.querySelector("[data-mix-cart]").textContent.includes("Thêm trọn bộ"));
    assert.equal(bundleRequests.length, 1);
    assert.deepEqual(bundleRequests[0].items, [
      { productId: 917, variantId: 9172, size: "L", color: "Xanh navy", quantity: 1 },
      { productId: 914, variantId: 9141, size: "M", color: "Xanh dương", quantity: 1 }
    ]);
    assert.equal(await page.locator("[data-mix-saved-select] option").count(), 2);
    await page.locator("[data-mix-buy]").click();
    const buyNowPayload = await page.evaluate(() => JSON.parse(sessionStorage.getItem("buy_now_checkout") || "null"));
    assert.equal(buyNowPayload?.mode, "buy_now");
    assert.deepEqual(buyNowPayload.items.map((item) => item.product_id), [917, 914]);
  } finally {
    await context.close();
  }
});
