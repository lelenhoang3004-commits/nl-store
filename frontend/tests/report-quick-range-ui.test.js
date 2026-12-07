import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let frontendServer;

before(async () => {
  frontendServer = await startFrontendTestServer();
  const useWebKit = process.env.UI_TEST_BROWSER === "webkit";
  const engine = useWebKit ? webkit : chromium;
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browser = await engine.launch({ headless: true, ...(!useWebKit && executablePath ? { executablePath } : {}) });
});

after(async () => {
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

test("report quick ranges synchronize the selected dates, chart grouping, and API queries", async () => {
  const page = await browser.newPage();
  const requests = [];
  await page.route("**/mock-api/v1/admin/reports**", async (route) => {
    const url = new URL(route.request().url());
    const section = url.searchParams.get("section");
    requests.push({
      dateFrom: url.searchParams.get("dateFrom"),
      dateTo: url.searchParams.get("dateTo"),
      period: url.searchParams.get("period"),
      section
    });
    const data = section === "overview" ? {
      overview: { revenue: 0, paidCompletedOrders: 0, totalOrders: 0, completedOrders: 0, cancelledOrders: 0 },
      previous: { revenue: 0, totalOrders: 0, completedOrders: 0, cancelledOrders: 0 }, trend: [], cost: null
    } : section === "products" ? {
      products: { bestSelling: [], slowSelling: [], byCategory: [], byBrand: [] },
      inventory: [], customers: { repeatRate: 0, returning: 0, total: 0, top: [] }
    } : { shipments: null, cod: null, returns: null };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.route("**/__report-range-test__", (route) => route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html lang='vi'><head><meta charset='utf-8'></head><body></body></html>"
    }));
    await page.goto(`${frontendServer.baseUrl}/__report-range-test__`);
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = `${window.location.origin}/mock-api/v1`;
      localStorage.setItem("fashion_admin_access_token", "report-range-test-token");
      localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "Report Test", role: "ADMIN" }));
      const reports = await import(`/admin/reports/reports.js?ui-range-test=${Date.now()}`);
      const root = document.createElement("main");
      root.innerHTML = await reports.createReportsPage();
      document.body.append(root);
      reports.initReportsPage(root);
    });
    await page.waitForFunction(() => document.querySelector("[data-report-status]")?.hidden === true);

    assert.equal(await page.locator("[data-report-period]").inputValue(), "month", "the default 30-day range starts grouped by month");
    assert.equal(await page.locator('[data-report-days="30"]').getAttribute("aria-pressed"), "true");

    for (const [days, period] of [[7, "week"], [30, "month"], [90, "quarter"], [365, "year"]]) {
      requests.length = 0;
      await page.locator(`[data-report-days="${days}"]`).click();
      await page.waitForFunction(() => document.querySelector("[data-report-status]")?.hidden === true);
      assert.equal(await page.locator("[data-report-period]").inputValue(), period, `${days} days selects ${period}`);
      assert.equal(await page.locator(`[data-report-days="${days}"]`).getAttribute("aria-pressed"), "true");
      assert.equal(requests.length, 3, "each report section receives a request");
      assert.deepEqual([...new Set(requests.map((request) => request.period))], [period], "all sections use the same grouping");
      assert.equal(new Set(requests.map((request) => `${request.dateFrom}|${request.dateTo}`)).size, 1, "all sections use the same date range");
    }

    await page.locator("[data-report-period]").selectOption("day");
    await page.waitForFunction(() => document.querySelector("[data-report-status]")?.hidden === true);
    assert.equal(await page.locator("[data-report-period]").inputValue(), "day", "manual grouping remains selectable");
    await page.locator('[data-report-days="365"]').click();
    await page.waitForFunction(() => document.querySelector("[data-report-status]")?.hidden === true);
    assert.equal(await page.locator("[data-report-period]").inputValue(), "year", "choosing a preset restores its matching grouping");
  } finally {
    await page.close();
  }
});
