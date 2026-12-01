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
