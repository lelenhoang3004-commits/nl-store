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
  const cmsRequests = [];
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
    salePrice: 199000,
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
    id: 917, name: "Áo hoodie", sku: "MIX-917", brand: "N&L", categoryName: "Áo nam", status: "active", price: 210000, salePrice: 100000, stock: 0, thumbnailUrl: "/uploads/images/mix-match-product.png",
    variants: [
      { id: 9171, sku: "MIX-917-M", size: "M", color: "Be", colorCode: "#c9b58e", price: 210000, stock: 3, status: "active" },
      { id: 9172, sku: "MIX-917-L", size: "L", color: "Xanh navy", colorCode: "#24365e", price: 215000, stock: 2, status: "active" }
    ]
  };
  const cap = { id: 918, name: "Mũ lưỡi trai", sku: "MIX-918", brand: "N&L", categoryName: "Phụ kiện", status: "active", price: 99000, salePrice: null, stock: 2, thumbnailUrl: "/uploads/images/mix-match-product.png", variants: [] };
  const products = [product, jacket, jeans, sneakers, hoodie, cap];
  const tryOnAssets = [
    [912, 9121, "male", "top", 24, 19, 52, 26, 20], [912, 9121, "female", "top", 24, 19, 52, 26, 20],
    [912, 9122, "male", "top", 24, 19, 52, 26, 20],
    [913, null, "both", "outer", 22, 17, 56, 29, 30], [914, 9141, "male", "bottom", 29, 41, 42, 40, 20], [914, 9141, "female", "bottom", 29, 41, 42, 40, 20],
    [915, null, "both", "shoes", 30, 83, 40, 13, 25], [917, 9171, "male", "top", 24, 19, 52, 26, 20], [917, 9172, "male", "top", 24, 19, 52, 26, 20],
    [918, null, "both", "head", 28, 2, 44, 13, 60]
  ].map(([productId, variantId, gender, zone, x, y, width, height, zIndex]) => ({
    type: "mix_match_tryon", title: `Try-on ${productId}`, imageUrl: `https://nl-store.onrender.com/uploads/images/tryon-${productId}-${variantId || "base"}.png`,
    content: { productId, variantId, gender, zone, x, y, width, height, rotation: 0, zIndex }
  }));
  const cmsItems = [
    ...tryOnAssets,
    { type: "mix_match_collection", contentKey: "qa-curated-look", title: "QA Curated Look", content: { looks: [{ key: "qa-look", name: "QA Look", productIds: [912] }] } }
  ];
  const transparentPixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/n2cAAAAASUVORK5CYII=", "base64");
  await page.route("https://nl-store.onrender.com/uploads/images/tryon-*.png", async (route) => route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: transparentPixel }));
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "a".repeat(64) } }) });
    const productMatch = url.pathname.match(/\/products\/(\d+)$/);
    if (productMatch && request.method() === "GET") {
      const found = products.find((item) => item.id === Number(productMatch[1]));
      return route.fulfill({ status: found ? 200 : 404, contentType: "application/json", body: JSON.stringify({ data: { product: found || null } }) });
    }
    if (url.pathname.endsWith("/products") && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products, pagination: { page: 1, totalPages: 1, totalItems: products.length } } }) });
    }
    if (url.pathname.endsWith("/cms") && request.method() === "GET") {
      cmsRequests.push(url.search);
      const items = url.searchParams.get("type") ? cmsItems.filter((item) => item.type === url.searchParams.get("type")) : cmsItems;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { items } }) });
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
    await page.locator("[data-mix-curated-section] .mix-curated-card").waitFor({ state: "visible" });
    assert.deepEqual(cmsRequests, [""], "published Mix & Match collections and try-on assets use one unfiltered public CMS request");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the fitting room should fit a phone viewport without horizontal page overflow");
    const modelBounds = await page.locator("[data-mix-mannequin] svg.mix-mannequin-svg").boundingBox();
    assert.ok(modelBounds?.height > 300, "the fitting room should show a full-body mannequin");
    const mannequinImage = page.locator("image.mix-mannequin-photo");
    const mannequinSprite = await mannequinImage.getAttribute("href");
    assert.match(mannequinSprite || "", /\/assets\/images\/mix-match-models-v2\.png$/);
    const maleClip = page.locator("#mix-mannequin-photo-clip-male rect");
    const maleClipX = await maleClip.getAttribute("x");
    assert.ok(Math.abs(Number(maleClipX) - 56.6666666667) < 0.001, "male model is centered inside an explicit half-sprite clip");
    assert.ok(Math.abs(Number(await maleClip.getAttribute("width")) - 206.6666666667) < 0.001);
    assert.ok(Number(await mannequinImage.getAttribute("width")) > 400, "the source remains full-resolution while the clip isolates the selected model");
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
    assert.ok(Number(await mannequinImage.getAttribute("x")) < 0, "female half is shifted under the same strict clip window");
    assert.equal(await page.locator("#mix-mannequin-photo-clip-female rect").getAttribute("x"), maleClipX);
    await page.locator("[data-mix-gender='male']").click();
    await page.getByRole("heading", { name: "Phòng phối đồ" }).waitFor({ state: "visible" });
    await page.locator("[data-mix-zoom='1']").click();
    assert.equal(await page.locator(".mix-mannequin-svg").evaluate((svg) => svg.style.transform), "scale(1.1)", "the mannequin zoom control scales the full model and its outfit layers together");
    await page.locator("[data-mix-zoom='-1']").click();
    assert.equal(await page.locator("[data-mix-zoom-level]").textContent(), "100%");
    await page.locator("[data-mix-add='912']").click();
    const variantSelect = page.locator("[data-mix-variant]");
    await variantSelect.waitFor({ state: "visible" });
    await variantSelect.selectOption("9121");
    assert.match(await page.locator("[data-mix-total]").textContent(), /250\.000/);
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-tryon-ready"), "true");
    assert.equal(await page.locator(".mix-tryon-layer").count(), 1, "a product is shown only from its configured transparent fitting asset");
    assert.equal(await page.locator(".mix-tryon-layer").getAttribute("x"), "76.80000000000001");
    assert.equal(await page.locator(".mix-tryon-layer").getAttribute("y"), "117.8");
    await variantSelect.selectOption("9122");
    assert.match(await page.locator("[data-mix-total]").textContent(), /240\.000/);
    await page.locator("[data-mix-undo]").click();
    assert.equal(await page.locator("[data-mix-variant]").inputValue(), "9121", "undo restores the previously selected color/size variant");
    assert.match(await page.locator("[data-mix-total]").textContent(), /250\.000/);
    await page.locator("[data-mix-add='918']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='head']").count(), 1, "the cap uses an explicitly mapped head asset");
    await page.locator("[data-mix-gender='female']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='head']").count(), 1, "the configured both-gender asset stays aligned after switching models");
    await page.locator("[data-mix-remove='1']").click();
    await page.locator("[data-mix-gender='male']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-product-id"), "912");
    await variantSelect.selectOption("9122");
    assert.match(await page.locator("[data-mix-total]").textContent(), /240\.000/);
    await page.locator("[data-mix-gender='female']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").count(), 0, "a variant without a matching female fitting asset is not displayed with a wrong color or fit");
    assert.match(await page.locator(".mix-tryon-notice").textContent(), /chưa có ảnh thử đồ chuẩn/i);
    await page.locator("[data-mix-gender='male']").click();
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-product-id"), "912");
    await page.locator("[data-mix-add='913']").click();
    assert.deepEqual(await page.locator("[data-mix-outfit-layer]").evaluateAll((layers) => layers.map((layer) => layer.dataset.mixOutfitLayer)), ["top", "outer"]);
    await page.locator("[data-mix-add='917']").click();
    assert.equal(await page.locator("[data-mix-item-count]").textContent(), "2 món", "a new top replaces the top already worn");
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-product-id"), "917");
    assert.equal(await page.locator("[data-mix-outfit-layer='top']").getAttribute("data-tryon-ready"), "true");
    await page.locator("[data-mix-variant][data-index='0']").selectOption("9172");
    assert.equal(await page.locator("[data-mix-outfit-layer='top'] image").getAttribute("href"), "https://nl-store.onrender.com/uploads/images/tryon-917-9172.png");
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
    await page.locator("[data-mix-compare]").click();
    await page.locator("[data-mix-compare-panel]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-mix-compare-panel] .mix-compare-columns article").count(), 2, "saved outfit comparison shows the current and saved looks");
    const pngDownload = page.waitForEvent("download");
    await page.locator("[data-mix-export]").click();
    assert.match((await pngDownload).suggestedFilename(), /\.png$/i, "a complete outfit with configured assets exports as a PNG");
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

test("Admin CMS configures a product variant fitting asset and rejects opaque image uploads", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  let imageUploadRequests = 0;
  const product = { id: 912, name: "Áo sơ mi mẫu", sku: "TRYON-912", categoryName: "Áo nữ", variants: [{ id: 9121, sku: "TRYON-912-S-BLACK", size: "S", color: "Đen", price: 250000, stock: 4, status: "active" }] };
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname.endsWith("/admin/cms/mix-match/stats")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { collections: [] } }) });
    if (url.pathname.endsWith("/admin/cms") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { items: [], pagination: { totalItems: 0 } } }) });
    if (url.pathname.endsWith("/products/912")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { product } }) });
    if (url.pathname.endsWith("/products")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { products: [product] } }) });
    if (url.pathname.endsWith("/uploads/images")) { imageUploadRequests++; return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, data: { image: { url: "https://nl-store.onrender.com/uploads/images/fitting.png" } } }) }); }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
  });
  try {
    await page.goto(`${frontendServer.baseUrl}/admin/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      localStorage.setItem("fashion_admin_access_token", "cms-tryon-test-token");
      localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "CMS Test", role: "ADMIN" }));
      const cms = await import("/admin/cms/cms.js");
      const root = document.createElement("main"); root.innerHTML = await cms.createCmsPage(); document.body.append(root); cms.initCmsPage(root);
    });
    await page.locator("[data-cms-new]").click();
    await page.locator('[name="type"]').selectOption("mix_match_tryon");
    assert.equal(await page.locator("[data-cms-tryon-fields]").isVisible(), true);
    assert.equal(await page.locator("[data-cms-content-field]").isVisible(), false, "try-on placement is configured with fields instead of raw JSON");
    assert.equal(await page.locator("[data-cms-image-file]").getAttribute("accept"), "image/png,image/webp");
    await page.locator("[data-tryon-product-search]").fill("áo sơ mi");
    await page.locator("[data-tryon-product-option='912']").waitFor({ state: "visible" });
    await page.locator("[data-tryon-product-option='912']").click();
    await page.locator("[data-tryon-variant]").selectOption("9121");
    assert.equal(await page.locator('[name="contentKey"]').inputValue(), "tryon-p912-9121-male");
    await page.locator('[name="imageUrl"]').fill("https://cdn.example.invalid/tryon.png");
    await page.locator('[name="tryOnX"]').fill("22");
    await page.locator("[data-cms-preview='desktop']").click();
    assert.equal(await page.locator("[data-cms-preview-content] .cms-tryon-model").count(), 1);
    assert.equal(await page.locator("[data-cms-preview-content] .cms-tryon-model image").count(), 2, "preview includes the neutral model and exact transparent layer");
    const opaquePng = await page.evaluate(async () => {
      const canvas = document.createElement("canvas"); canvas.width = 4; canvas.height = 4;
      const context = canvas.getContext("2d"); context.fillStyle = "#fff"; context.fillRect(0, 0, 4, 4);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png")); return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    await page.locator("[data-cms-preview-close]").click();
    await page.locator("[data-cms-image-file]").setInputFiles({ name: "opaque.png", mimeType: "image/png", buffer: Buffer.from(opaquePng) });
    await page.waitForFunction(() => document.querySelector("[data-cms-error]")?.textContent.includes("nền trong suốt"));
    assert.equal(imageUploadRequests, 0, "opaque ad imagery is blocked before it reaches R2");
  } finally { await context.close(); }
});
