import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
const products = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  name: `Scroll test item ${index + 1}`,
  sku: `SCROLL-${index + 1}`,
  status: "active",
  price: 100000 + index * 10000,
  stock: 20,
  sold: index,
  createdAt: new Date(Date.now() - index * 60_000).toISOString(),
  thumbnailUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='2'/%3E",
  categoryName: "Thời trang"
}));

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

test("customer section and page navigation stay stable in Chromium and WebKit", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 900 }
    ]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.route(`${apiBase}/**`, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const payload = pathname.endsWith("/products")
          ? { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } }
          : pathname.endsWith("/categories")
            ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
            : { data: {} };
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
      });

      try {
        await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
        const menuToggle = page.locator("[data-customer-menu-toggle]");
        if (await menuToggle.isVisible()) await menuToggle.click();
        await page.locator("[data-customer-nav] a[href='#new-arrival']").waitFor({ state: "visible" });
        await page.locator("#new-arrival").waitFor({ state: "visible" });
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));

        await page.locator("[data-customer-nav] a[href='#new-arrival']").click();
        await page.waitForFunction(() => location.hash === "#new-arrival");
        const sectionPosition = await page.locator("#new-arrival").evaluate((section) => ({
          top: section.getBoundingClientRect().top,
          y: window.scrollY
        }));
        assert.ok(sectionPosition.y > 0, `Hàng mới should be brought into view at ${viewport.width}px`);
        assert.ok(sectionPosition.top >= 0 && sectionPosition.top < 170, `section should align under the sticky header: ${JSON.stringify(sectionPosition)}`);

        await page.waitForTimeout(500);
        const stableSectionPosition = await page.evaluate(() => window.scrollY);
        assert.ok(Math.abs(stableSectionPosition - sectionPosition.y) <= 2, `scroll position drifted after section load at ${viewport.width}px`);

        const userScrollPosition = await page.evaluate(() => {
          const requestedTop = Math.min(1200, document.documentElement.scrollHeight - window.innerHeight - 80);
          window.scrollTo({ top: requestedTop, behavior: "instant" });
          window.dispatchEvent(new PopStateEvent("popstate"));
          window.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
          window.scrollTo({ top: requestedTop + 20, behavior: "instant" });
          return window.scrollY;
        });
        await page.waitForTimeout(120);
        assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - userScrollPosition) <= 2, `${engine} ${viewport.width}px: pending history scroll must stop when the user scrolls`);

        await page.evaluate(() => { location.hash = "#products"; });
        await page.waitForFunction(() => location.hash === "#products");
        await page.waitForTimeout(100);
        const routeStartPosition = await page.evaluate(() => window.scrollY);
        assert.ok(routeStartPosition <= 2, `new route should start at page top at ${viewport.width}px, got ${routeStartPosition}`);
        await page.waitForTimeout(500);
        assert.ok((await page.evaluate(() => window.scrollY)) <= 2, `late data must not scroll the new route at ${viewport.width}px`);

        await page.goBack();
        await page.waitForFunction(() => location.hash === "#new-arrival");
        await page.waitForFunction(() => {
          const top = document.querySelector("#new-arrival")?.getBoundingClientRect().top;
          return Number.isFinite(top) && top >= 0 && top < 170;
        }, null, { timeout: 3000 });
        const backPosition = await page.locator("#new-arrival").evaluate((section) => section.getBoundingClientRect().top);
        assert.ok(backPosition >= 0 && backPosition < 170, `${engine} ${viewport.width}px: Back should restore the selected section, top=${backPosition}`);
        await page.goForward();
        await page.waitForFunction(() => location.hash === "#products");
        await page.waitForFunction(() => window.scrollY <= 2, null, { timeout: 3000 });
      } finally {
        await context.close();
      }
    }
  }
});

test("cached product details appear immediately and do not wait for related products", async () => {
  const image = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'/%3E";
  const summary = { id: 8, name: "Cached hoodie eight", category: "Áo khoác", image, price: 880000, comparePrice: 990000 };
  const detail = { id: 8, name: "Verified hoodie eight", sku: "FAST-8", status: "active", price: 910000, salePrice: null, stock: 4, sold: 2, categoryId: 5, categoryName: "Áo khoác", thumbnailUrl: image, galleryUrls: [], variants: [] };

  for (const [engine, browser] of Object.entries(browsers)) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1366, height: 900 }]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      let releaseDetail;
      let releaseRelated;
      let markDetailRequested;
      let markRelatedRequested;
      const detailGate = new Promise((resolve) => { releaseDetail = resolve; });
      const relatedGate = new Promise((resolve) => { releaseRelated = resolve; });
      const detailRequested = new Promise((resolve) => { markDetailRequested = resolve; });
      const relatedRequested = new Promise((resolve) => { markRelatedRequested = resolve; });
      await page.route(`${apiBase}/**`, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/products/8")) {
          markDetailRequested();
          await detailGate;
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { product: detail } }) });
        }
        if (url.pathname.endsWith("/products") && url.searchParams.has("categoryId")) {
          if (url.searchParams.get("categoryId") === "5") {
            markRelatedRequested();
            await relatedGate;
          }
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }) });
        }
        const payload = url.pathname.endsWith("/products")
          ? { data: { products: [detail], pagination: { page: 1, totalPages: 1, totalItems: 1 } } }
          : url.pathname.endsWith("/categories")
            ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
            : { data: {} };
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
      });

      try {
        await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
        await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
        const routeChangeAt = await page.evaluate((product) => {
          window.__homepageProducts = [product];
          window.__productRouteChangedAt = performance.now();
          window.location.hash = "#product-detail/8";
          return window.__productRouteChangedAt;
        }, summary);
        await page.locator("[data-product-preview] h1").waitFor({ state: "visible" });
        await detailRequested;
        const preview = await page.evaluate((startedAt) => ({
          elapsed: performance.now() - startedAt,
          title: document.querySelector("[data-product-detail] h1")?.textContent,
          price: document.querySelector("[data-product-detail] .product-detail-price")?.textContent,
          image: document.querySelector("[data-product-detail] img")?.getAttribute("src"),
          addDisabled: document.querySelector("[data-product-detail-add-to-cart]")?.disabled
        }), routeChangeAt);
        assert.equal(preview.title, summary.name, `${engine} ${viewport.width}px should show the list title before the detail API responds`);
        assert.ok(preview.elapsed < 200, `${engine} ${viewport.width}px cached preview should appear within 200ms (${preview.elapsed}ms)`);
        assert.ok(preview.price.includes("880.000"), `${engine} should show the cached price as provisional`);
        assert.ok(preview.image.includes("data:image"), `${engine} should show the cached image immediately`);
        assert.equal(preview.addDisabled, true, `${engine} must keep purchases disabled until detail data is verified`);

        releaseDetail();
        await page.locator("[data-product-detail] h1").filter({ hasText: detail.name }).waitFor({ state: "visible" });
        await relatedRequested;
        assert.equal(await page.locator("[data-product-detail-add-to-cart]").isEnabled(), true, `${engine} verified stock enables add-to-cart before related results finish`);
        assert.equal(await page.locator("[data-related-content]").textContent(), "Danh sách sản phẩm liên quan sẽ tải sau.");
      } finally {
        releaseDetail();
        releaseRelated();
        await context.close();
      }
    }
  }
});

test("switching product routes discards the previous product response", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    let releaseFirst;
    let releaseSecond;
    const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
    const secondGate = new Promise((resolve) => { releaseSecond = resolve; });
    let markFirstRequested;
    let markSecondRequested;
    const firstRequested = new Promise((resolve) => { markFirstRequested = resolve; });
    const secondRequested = new Promise((resolve) => { markSecondRequested = resolve; });
    const image = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'/%3E";
    const product = (id) => ({ id, name: `Verified product ${id}`, sku: `SWITCH-${id}`, status: "active", price: 500000, stock: 2, sold: 0, categoryId: id, categoryName: "Áo", thumbnailUrl: image, variants: [] });

    await page.route(`${apiBase}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/products/8")) {
        markFirstRequested();
        await firstGate;
        try { return await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { product: product(8) } }) }); } catch { return; }
      }
      if (url.pathname.endsWith("/products/9")) {
        markSecondRequested();
        await secondGate;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { product: product(9) } }) });
      }
      if (url.pathname.endsWith("/products")) {
        const products = url.searchParams.has("categoryId") ? [] : [product(8)];
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products, pagination: { page: 1, totalPages: 1, totalItems: products.length } } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { categories: [] } }) });
    });

    try {
      await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
      await page.evaluate(() => { window.__homepageProducts = [{ id: 8, name: "Preview eight", image: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", price: 500000 }]; location.hash = "#product-detail/8"; });
      await firstRequested;
      await page.evaluate(() => { window.__homepageProducts = [{ id: 9, name: "Preview nine", image: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", price: 600000 }]; location.hash = "#product-detail/9"; });
      await secondRequested;
      assert.equal(await page.locator("[data-product-detail] h1").textContent(), "Preview nine");
      releaseSecond();
      await page.locator("[data-product-detail] h1").filter({ hasText: "Verified product 9" }).waitFor({ state: "visible" });
      releaseFirst();
      await page.waitForTimeout(80);
      assert.equal(await page.locator("[data-product-detail] h1").textContent(), "Verified product 9", `${engine}: late response for product 8 must not replace product 9`);
      assert.equal(await page.locator("body").getByText("Verified product 8", { exact: true }).count(), 0);
    } finally {
      releaseFirst();
      releaseSecond();
      await context.close();
    }
  }
});

test("a failed product verification keeps the preview and never enables purchase", async () => {
  const image = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'/%3E";

  for (const [engine, browser] of Object.entries(browsers)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route(`${apiBase}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/products/8")) {
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Product API unavailable" }) });
      }
      if (url.pathname.endsWith("/products")) {
        const items = url.searchParams.has("categoryId") ? [] : [{ id: 8, name: "Cached preview after outage", status: "active", price: 870000, stock: 3, categoryName: "Áo", thumbnailUrl: image }];
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { products: items, pagination: { page: 1, totalPages: 1, totalItems: items.length } } }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { categories: [] } }) });
    });

    try {
      await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
      await page.evaluate((source) => {
        window.__homepageProducts = [source];
        location.hash = "#product-detail/8";
      }, { id: 8, name: "Cached preview after outage", image, price: 870000 });
      await page.locator("[data-product-verification]").filter({ hasText: "Không xác minh được giá và tồn kho" }).waitFor({ state: "visible" });
      assert.equal(await page.locator("[data-product-detail] h1").textContent(), "Cached preview after outage", `${engine}: the cached title remains visible after API failure`);
      assert.equal(await page.locator("[data-product-detail-add-to-cart]").isDisabled(), true, `${engine}: cached stock cannot authorize purchase`);
      assert.equal(await page.locator("[data-product-detail-buy-now]").isDisabled(), true);
    } finally {
      await context.close();
    }
  }
});

test("Back restores the saved customer page scroll position", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    await page.route(`${apiBase}/**`, async (route) => {
      const url = new URL(route.request().url());
      const payload = url.pathname.endsWith("/products")
        ? { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } }
        : url.pathname.endsWith("/categories")
          ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
          : { data: {} };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
    });

    try {
      await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
      await page.evaluate(() => {
        window.scrollTo({ top: 700, behavior: "instant" });
        const link = document.createElement("a");
        link.href = "#products";
        link.textContent = "Open products";
        link.style.cssText = "position:fixed;inset:8px auto auto 8px;z-index:99999";
        document.body.append(link);
      });
      const savedPosition = await page.evaluate(() => window.scrollY);
      assert.ok(savedPosition > 100, `${engine}: home page should be scrolled before navigation`);
      await page.getByText("Open products", { exact: true }).click();
      await page.waitForFunction(() => location.hash === "#products");
      await page.locator("[data-product-grid-shell]").waitFor({ state: "attached" });
      await page.waitForFunction(() => window.scrollY <= 2);
      await page.goBack();
      await page.waitForFunction(() => location.hash === "#home");
      await page.waitForFunction((expected) => Math.abs(window.scrollY - expected) <= 2, savedPosition, { timeout: 3000 });
    } finally {
      await context.close();
    }
  }
});

test("late catalog refresh preserves the current scroll position and chatbot work is throttled", async () => {
  const refreshedProducts = products.map((product, index) => ({ ...product, name: `Freshly updated item ${index + 1}` }));
  const productUrl = `${apiBase}/products?view=card&page=1&limit=20&sortBy=createdAt&sortOrder=desc`;
  const cachedPayload = { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } };

  for (const [engine, browser] of Object.entries(browsers)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    let releaseProductResponse;
    let markProductRefreshRequested;
    const productResponseGate = new Promise((resolve) => { releaseProductResponse = resolve; });
    const productRefreshRequested = new Promise((resolve) => { markProductRefreshRequested = resolve; });

    await page.addInitScript(({ key, data }) => {
      localStorage.setItem(key, JSON.stringify({ version: 1, loadedAt: Date.now() - 60_000, data }));
    }, { key: `nl-public-json-v1:${productUrl}`, data: cachedPayload });
    await page.route(`${apiBase}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/products") && url.searchParams.get("view") === "card") {
        markProductRefreshRequested();
        await productResponseGate;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data: { products: refreshedProducts, pagination: { page: 1, totalPages: 2, totalItems: refreshedProducts.length } } })
        });
      }
      const payload = url.pathname.endsWith("/categories")
        ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
        : { data: {} };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
    });

    try {
      await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
      await productRefreshRequested;
      await page.evaluate(() => window.scrollTo({ top: 1200, behavior: "instant" }));
      await page.waitForTimeout(80);
      const beforeRefresh = await page.evaluate(() => window.scrollY);
      assert.ok(beforeRefresh > 100, `${engine}: test page must be scrolled before refresh`);

      releaseProductResponse();
      await page.waitForFunction(() => window.__homepageProducts?.[0]?.name === "Freshly updated item 1");
      await page.waitForTimeout(250);
      const afterRefresh = await page.evaluate(() => window.scrollY);
      assert.ok(Math.abs(afterRefresh - beforeRefresh) <= 2, `${engine}: catalog refresh moved the page from ${beforeRefresh} to ${afterRefresh}`);

      const collisionChecks = await page.evaluate(async () => {
        await new Promise((resolve) => setTimeout(resolve, 180));
        const original = Element.prototype.getBoundingClientRect;
        let reads = 0;
        Element.prototype.getBoundingClientRect = function (...args) {
          reads += 1;
          return original.apply(this, args);
        };
        try {
          for (let index = 0; index < 20; index += 1) window.dispatchEvent(new Event("scroll"));
          await new Promise((resolve) => setTimeout(resolve, 40));
          const duringBurst = reads;
          await new Promise((resolve) => setTimeout(resolve, 120));
          return { duringBurst, afterDebounce: reads };
        } finally {
          Element.prototype.getBoundingClientRect = original;
        }
      });
      assert.equal(collisionChecks.duringBurst, 0, `${engine}: chatbot collision scan should not run once per scroll frame`);
      assert.ok(collisionChecks.afterDebounce > 0 && collisionChecks.afterDebounce < 500, `${engine}: chatbot should check actions once after scrolling settles`);

      const animation = await page.locator("#customer-main").evaluate((main) => getComputedStyle(main, "::before").animationName);
      assert.equal(animation, "none", `${engine}: decorative blur layer should not animate continuously during native scrolling`);
    } finally {
      releaseProductResponse();
      await context.close();
    }
  }
});

test("customer page and vertical scroll containers stay still while the visitor is idle", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1366, height: 900 }
    ]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.route(`${apiBase}/**`, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const payload = pathname.endsWith("/products")
          ? { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } }
          : pathname.endsWith("/categories")
            ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
            : { data: {} };
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
      });

      try {
        await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
        await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
        await page.evaluate(() => document.fonts?.ready);
        await page.evaluate(() => {
          const target = Math.max(0, document.documentElement.scrollHeight - window.innerHeight - 80);
          window.scrollTo({ top: target, left: 0, behavior: "instant" });
        });
        await page.waitForTimeout(250);

        const idleSnapshot = await page.evaluate(async () => {
          const elements = Array.from(document.querySelectorAll("body *"))
            .filter((element) => {
              if (!element.getClientRects().length) return false;
              const overflowY = getComputedStyle(element).overflowY;
              return ["auto", "scroll", "overlay"].includes(overflowY)
                && element.scrollHeight > element.clientHeight + 2;
            });
          const containers = elements.map((element, index) => ({
              key: element.id || element.className?.toString().split(" ")[0] || `scroll-${index}`,
              top: element.scrollTop
            }));
          const start = { windowY: window.scrollY, containers };
          const samples = [];
          for (let index = 0; index < 30; index += 1) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            samples.push({
              windowY: window.scrollY,
              containers: elements.map((element) => element.scrollTop)
            });
          }
          return { start, samples };
        });

        assert.ok(idleSnapshot.start.windowY > 0, `${engine} ${viewport.width}px: page should be scrollable before idle sampling`);
        for (const [sampleIndex, sample] of idleSnapshot.samples.entries()) {
          assert.ok(
            Math.abs(sample.windowY - idleSnapshot.start.windowY) <= 2,
            `${engine} ${viewport.width}px: window moved while idle at sample ${sampleIndex}: ${idleSnapshot.start.windowY} -> ${sample.windowY}`
          );
          idleSnapshot.start.containers.forEach((container, containerIndex) => {
            const currentTop = sample.containers[containerIndex];
            assert.ok(
              Math.abs(currentTop - container.top) <= 2,
              `${engine} ${viewport.width}px: ${container.key} moved while idle at sample ${sampleIndex}: ${container.top} -> ${currentTop}`
            );
          });
        }
      } finally {
        await context.close();
      }
    }
  }
});
