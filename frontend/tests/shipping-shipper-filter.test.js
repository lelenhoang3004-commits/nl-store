import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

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

test("shipper tab filters accounts by active and inactive status", async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route("**/__shipping-shipper-filter-test__", (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><html lang='vi'><head><meta charset='utf-8'></head><body></body></html>"
  }));
  await page.goto(`${frontendServer.baseUrl}/__shipping-shipper-filter-test__`);

  try {
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = `${location.origin}/api/v1`;
      const realFetch = window.fetch.bind(window);
      window.__shippingFilterRequests = [];
      window.fetch = async (input, options) => {
        const url = new URL(input, location.href);
        if (!url.pathname.startsWith("/api/v1/admin/shipping/")) return realFetch(input, options);
        window.__shippingFilterRequests.push({ path: url.pathname, status: url.searchParams.get("status") });
        const data = url.pathname.endsWith("/dashboard")
          ? { active: 0, delivered: 0, successRate: 0, codPendingAmount: 0, codPendingCount: 0, codCollectedAmount: 0, shippers: [] }
          : { items: [], pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 1 } };
        return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "Content-Type": "application/json" } });
      };

      const { createShippingPage, initShippingPage } = await import("/admin/shipping/shipping.js?v=shipper-filter-test");
      const root = document.createElement("div");
      root.innerHTML = await createShippingPage();
      document.body.append(root);
      window.__shippingFilterRoot = root;
      window.__stopShippingPage = initShippingPage(root);
    });

    await page.locator('[data-shipping-tab="shippers"]').click();
    await page.waitForFunction(() => window.__shippingFilterRequests.filter((request) => request.path.endsWith("/shippers")).length >= 2);
    assert.equal(await page.locator("[data-shipment-filter]").isVisible(), true);
    assert.equal((await page.locator("[data-shipment-filter] span").textContent()).trim(), "Trạng thái tài khoản");
    assert.deepEqual(await page.locator('[name="status"] option').evaluateAll((options) => options.map((option) => option.value)), ["all", "active", "inactive"]);

    for (const status of ["active", "inactive"]) {
      await page.locator('[name="status"]').selectOption(status);
      await page.locator(".shipping-admin-filter-button").click();
      await page.waitForFunction((expectedStatus) => window.__shippingFilterRequests.at(-1)?.status === expectedStatus, status);
      const lastRequest = await page.evaluate(() => window.__shippingFilterRequests.at(-1));
      assert.equal(lastRequest.path.endsWith("/shippers"), true);
      assert.equal(lastRequest.status, status);
    }

    await page.locator('[data-shipping-tab="orders"]').click();
    await page.waitForFunction(() => window.__shippingFilterRequests.some((request) => request.path.endsWith("/orders")));
    assert.deepEqual(await page.locator('[name="status"] option').evaluateAll((options) => options.map((option) => option.value)), [
      "all", "unassigned", "assigned", "accepted", "picked_up", "in_transit", "delivered", "failed", "returning", "returned"
    ]);
  } finally {
    await page.close();
  }
});
