import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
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
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

test("customer section and page navigation stay stable without delayed smooth scrolling", async () => {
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

      await page.evaluate(() => { location.hash = "#products"; });
      await page.waitForFunction(() => location.hash === "#products");
      await page.waitForTimeout(100);
      const routeStartPosition = await page.evaluate(() => window.scrollY);
      assert.ok(routeStartPosition <= 2, `new route should start at page top at ${viewport.width}px, got ${routeStartPosition}`);
      await page.waitForTimeout(500);
      assert.ok((await page.evaluate(() => window.scrollY)) <= 2, `late data must not scroll the new route at ${viewport.width}px`);

      await page.goBack();
      await page.waitForFunction(() => location.hash === "#new-arrival");
      await page.waitForTimeout(100);
      const backPosition = await page.locator("#new-arrival").evaluate((section) => section.getBoundingClientRect().top);
      assert.ok(backPosition >= 0 && backPosition < 170, `Back should restore the selected section at ${viewport.width}px`);
      await page.goForward();
      await page.waitForFunction(() => location.hash === "#products");
      await page.waitForTimeout(150);
      assert.ok((await page.evaluate(() => window.scrollY)) <= 2, `Forward to a page route should remain stable at ${viewport.width}px`);
    } finally {
      await context.close();
    }
  }
});
