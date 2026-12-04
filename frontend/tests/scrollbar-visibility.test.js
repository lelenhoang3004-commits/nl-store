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

test("customer and admin scrollbars stay hidden without disabling native scrolling", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1366, height: 900 }
    ]) {
      for (const app of [
        { name: "customer", path: "/customer/#home", ready: "[data-home-content][data-loaded='true']" },
        { name: "admin", path: "/admin/#dashboard", ready: "#admin-main" }
      ]) {
        const context = await browser.newContext({ viewport });
        const page = await context.newPage();
        await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 204, body: "" }));
        await page.route("https://fonts.gstatic.com/**", (route) => route.fulfill({ status: 204, body: "" }));
        await page.route("https://cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 204, body: "" }));
        await page.route(`${apiBase}/**`, async (route) => {
          const pathname = new URL(route.request().url()).pathname;
          const payload = pathname.endsWith("/products")
            ? { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } }
            : pathname.endsWith("/categories")
              ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
              : pathname.endsWith("/brands")
                ? { data: { items: [{ id: 1, name: "N&L Atelier", slug: "nl-atelier" }] } }
              : { data: {} };
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
        });

        try {
          await page.goto(`${frontendServer.baseUrl}${app.path}`, { waitUntil: "domcontentloaded" });
          await page.locator(app.ready).waitFor({ state: app.name === "admin" ? "attached" : "visible" });
          await page.evaluate(() => {
            const spacer = document.createElement("div");
            spacer.dataset.scrollRegressionSpacer = "";
            spacer.style.cssText = "display:block;width:100%;height:160vh;";
            document.body.appendChild(spacer);

            const inner = document.createElement("div");
            inner.dataset.scrollRegressionInner = "";
            inner.style.cssText = "position:fixed;top:12px;left:12px;width:120px;height:120px;overflow:auto;z-index:2000;";
            inner.innerHTML = '<div style="width:420px;height:480px"></div>';
            document.body.appendChild(inner);
          });

          const styleAndLayout = await page.evaluate(() => {
            const inner = document.querySelector("[data-scroll-regression-inner]");
            const rootScrollbar = getComputedStyle(document.documentElement, "::-webkit-scrollbar");
            const innerScrollbar = getComputedStyle(inner, "::-webkit-scrollbar");
            const layout = document.querySelector(".customer-main, .admin-main");
            const beforeLock = layout?.getBoundingClientRect();
            const scrollWidthBeforeLock = document.documentElement.scrollWidth;
            const clientWidth = document.documentElement.clientWidth;
            document.body.style.overflow = "hidden";
            const afterLock = layout?.getBoundingClientRect();
            document.body.style.overflow = "";
            return {
              rootWidth: getComputedStyle(document.documentElement).scrollbarWidth,
              bodyWidth: getComputedStyle(document.body).scrollbarWidth,
              innerWidth: getComputedStyle(inner).scrollbarWidth,
              rootScrollbarDisplay: rootScrollbar.display,
              innerScrollbarDisplay: innerScrollbar.display,
              innerCanScrollY: inner.scrollHeight > inner.clientHeight,
              innerCanScrollX: inner.scrollWidth > inner.clientWidth,
              documentWidth: scrollWidthBeforeLock,
              viewportWidth: clientWidth,
              layoutWidthBeforeLock: beforeLock?.width ?? 0,
              layoutWidthAfterLock: afterLock?.width ?? 0,
              layoutLeftBeforeLock: beforeLock?.left ?? 0,
              layoutLeftAfterLock: afterLock?.left ?? 0
            };
          });

          assert.equal(styleAndLayout.rootWidth, "none", `${engine} ${app.name} ${viewport.width}px: root scrollbar should be hidden`);
          assert.equal(styleAndLayout.bodyWidth, "none", `${engine} ${app.name} ${viewport.width}px: body scrollbar should be hidden`);
          assert.equal(styleAndLayout.innerWidth, "none", `${engine} ${app.name} ${viewport.width}px: nested scrollbar should be hidden`);
          assert.equal(styleAndLayout.rootScrollbarDisplay, "none", `${engine} ${app.name}: WebKit root scrollbar should be hidden`);
          assert.equal(styleAndLayout.innerScrollbarDisplay, "none", `${engine} ${app.name}: WebKit nested scrollbar should be hidden`);
          assert.ok(styleAndLayout.innerCanScrollY && styleAndLayout.innerCanScrollX, `${engine} ${app.name}: inner scroll area should remain scrollable`);
          assert.ok(styleAndLayout.documentWidth <= styleAndLayout.viewportWidth + 1, `${engine} ${app.name} ${viewport.width}px: page should not overflow horizontally (${styleAndLayout.documentWidth}/${styleAndLayout.viewportWidth})`);
          assert.ok(Math.abs(styleAndLayout.layoutWidthBeforeLock - styleAndLayout.layoutWidthAfterLock) <= 1, `${engine} ${app.name}: opening a modal should not shift the layout width`);
          assert.ok(Math.abs(styleAndLayout.layoutLeftBeforeLock - styleAndLayout.layoutLeftAfterLock) <= 1, `${engine} ${app.name}: opening a modal should not shift the layout position`);

          await page.mouse.move(viewport.width / 2, viewport.height / 2);
          await page.mouse.wheel(0, 560);
          await page.waitForFunction(() => window.scrollY > 0);
          const beforeModal = await page.evaluate(() => window.scrollY);
          await page.evaluate(() => { document.body.style.overflow = "hidden"; });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
          await page.evaluate(() => { document.body.style.overflow = ""; });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
          const afterModal = await page.evaluate(() => window.scrollY);
          assert.ok(Math.abs(afterModal - beforeModal) <= 1, `${engine} ${app.name}: modal lock changed scroll position ${beforeModal} -> ${afterModal}`);

          const innerScroll = await page.evaluate(() => {
            const inner = document.querySelector("[data-scroll-regression-inner]");
            inner.scrollTop = inner.scrollHeight;
            inner.scrollLeft = inner.scrollWidth;
            return {
              top: inner.scrollTop,
              maxTop: inner.scrollHeight - inner.clientHeight,
              left: inner.scrollLeft,
              maxLeft: inner.scrollWidth - inner.clientWidth
            };
          });
          assert.ok(innerScroll.top > 0 && innerScroll.top === innerScroll.maxTop, `${engine} ${app.name}: nested vertical scrolling should reach the end`);
          assert.ok(innerScroll.left > 0 && innerScroll.left === innerScroll.maxLeft, `${engine} ${app.name}: nested horizontal scrolling should reach the end`);

          await page.keyboard.press("End");
          await page.waitForFunction(() => window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2);
          const reachedPageEnd = await page.evaluate(() => window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 2);
          assert.equal(reachedPageEnd, true, `${engine} ${app.name}: keyboard scrolling should reach the page end`);
        } finally {
          await context.close();
        }
      }
    }
  }
});

test("storefront marquees pause outside the viewport and honor reduced motion", async () => {
  for (const [engine, browser] of Object.entries(browsers)) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion
      });
      const page = await context.newPage();
      await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 204, body: "" }));
      await page.route("https://fonts.gstatic.com/**", (route) => route.fulfill({ status: 204, body: "" }));
      await page.route("https://cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 204, body: "" }));
      await page.route(`${apiBase}/**`, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const payload = pathname.endsWith("/products")
          ? { data: { products, pagination: { page: 1, totalPages: 2, totalItems: products.length } } }
          : pathname.endsWith("/categories")
            ? { data: { categories: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } } }
            : pathname.endsWith("/brands")
              ? { data: { items: [{ id: 1, name: "N&L Atelier", slug: "nl-atelier" }] } }
            : { data: {} };
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
      });

      try {
        await page.goto(`${frontendServer.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
        await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
        const brandTrack = page.locator("[data-brand-showcase-track]");
        await brandTrack.waitFor({ state: "attached" });

        const initialTransform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
        assert.equal(initialTransform, "none", `${engine}: offscreen brand marquee should not animate`);

        await page.evaluate(() => {
          const slider = document.querySelector("[data-brand-showcase-slider]");
          const top = slider.getBoundingClientRect().top + window.scrollY - 200;
          window.scrollTo({ top, left: 0, behavior: "instant" });
        });

        if (reducedMotion === "reduce") {
          await page.waitForTimeout(240);
          const transform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
          assert.equal(transform, "none", `${engine}: reduced-motion preference should stop the marquee`);
        } else {
          await page.waitForFunction(() => getComputedStyle(document.querySelector("[data-brand-showcase-track]")).transform !== "none");
          const firstTransform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
          await page.waitForTimeout(120);
          const nextTransform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
          assert.notEqual(nextTransform, firstTransform, `${engine}: visible marquee should retain its existing motion`);

          await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
          await page.waitForTimeout(240);
          const stoppedTransform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
          await page.waitForTimeout(120);
          const stableTransform = await brandTrack.evaluate((track) => getComputedStyle(track).transform);
          assert.equal(stableTransform, stoppedTransform, `${engine}: offscreen marquee should stop scheduling animation frames`);
        }
      } finally {
        await context.close();
      }
    }
  }
});
