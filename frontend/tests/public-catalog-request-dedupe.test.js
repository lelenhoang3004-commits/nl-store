import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let frontendServer;

before(async () => {
  frontendServer = await startFrontendTestServer();
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await frontendServer?.close();
});

test("customer shell, homepage, and Mix & Match share identical public category and CMS GETs", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const requestCounts = new Map();
  const blockedWrites = [];
  const apiRequests = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/")) apiRequests.push(`${request.method()} ${request.url()}`);
  });

  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== frontendServer.baseUrl) return route.abort();
    if (url.pathname === "/assets/js/app-config.js") {
      const response = await route.fetch();
      const source = await response.text();
      return route.fulfill({
        response,
        body: `${source}\nwindow.FASHION_API_BASE_URL = ${JSON.stringify(`${frontendServer.baseUrl}/api/v1`)}; window.FASHION_API_ORIGIN = "https://nl-store.onrender.com";`
      });
    }
    if (!url.pathname.startsWith("/api/v1/")) return route.continue();
    if (request.method() !== "GET") {
      blockedWrites.push(`${request.method()} ${url.pathname}`);
      return route.abort();
    }

    requestCounts.set(url.pathname, (requestCounts.get(url.pathname) || 0) + 1);
    const data = url.pathname.endsWith("/categories")
      ? { categories: [{ id: 1, name: "QA Category", slug: "qa-category", sortOrder: 1 }], pagination: { page: 1, totalPages: 1 } }
      : url.pathname.endsWith("/cms")
        ? { items: [] }
        : url.pathname.endsWith("/products")
          ? { products: [{ id: 71, name: "QA Product", price: 50000, stock: 2, status: "active", variants: [] }], pagination: { page: 1, totalPages: 1 } }
          : {};
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    try {
      await page.waitForFunction(() => document.querySelector("[data-home-content]")?.dataset.loaded === "true", null, { timeout: 10000 });
    } catch {
      throw new Error(JSON.stringify({ apiRequests, pageErrors, requestCounts: [...requestCounts] }));
    }

    assert.equal(requestCounts.get("/api/v1/categories"), 1, "navigation and homepage must share the category GET");
    assert.equal(requestCounts.get("/api/v1/cms"), 1, "layout and homepage must share the CMS GET");

    await page.evaluate(() => { window.location.hash = "mix-match"; });
    await page.waitForSelector("[data-mix-products]", { timeout: 10000 });
    await page.waitForTimeout(250);

    assert.equal(requestCounts.get("/api/v1/categories"), 1, "Mix & Match navigation must not repeat an identical category GET");
    assert.equal(requestCounts.get("/api/v1/cms"), 1, "layout, homepage, and Mix & Match must share the public CMS GET");
    assert.deepEqual(blockedWrites, [], "the deduplication check must not perform API writes");
  } finally {
    await context.close();
  }
});
