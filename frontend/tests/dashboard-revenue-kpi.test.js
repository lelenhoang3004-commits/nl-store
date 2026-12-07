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

test("dashboard total revenue remains rendered and readable in the light theme", async () => {
  const page = await browser.newPage();
  await page.route("**/mock-api/v1/admin/dashboard**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data: {
      summary: { totalRevenue: 82745999, todayRevenue: 0, monthRevenue: 82745999, totalOrders: 67, todayOrders: 0, pendingOrders: 31, shippingOrders: 0, completedOrders: 30, cancelledOrders: 4, paidOrders: 31, unpaidOrders: 36, totalCustomers: 14, totalProducts: 7 },
      revenueChart: [], ordersByStatus: [], paymentsByMethod: [], topProducts: [], recentOrders: []
    } })
  }));

  try {
    await page.route("**/__dashboard-revenue-test__", (route) => route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html lang='vi'><head><meta charset='utf-8'></head><body></body></html>"
    }));
    await page.goto(`${frontendServer.baseUrl}/__dashboard-revenue-test__`);
    await page.addStyleTag({ url: `${frontendServer.baseUrl}/assets/css/variables.css` });
    await page.addStyleTag({ url: `${frontendServer.baseUrl}/admin/dashboard/dashboard.css?v=20261207-revenue-contrast-v3` });
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = `${window.location.origin}/mock-api/v1`;
      const dashboard = await import(`/admin/dashboard/dashboard.js?revenue-kpi-test=${Date.now()}`);
      const root = document.createElement("main");
      root.innerHTML = await dashboard.createDashboard();
      document.body.append(root);
      dashboard.initDashboard(root);
    });

    const totalCard = page.locator(".dashboard-kpi-group.is-revenue .stat-card").first();
    await page.waitForFunction(() => document.querySelector(".dashboard-kpi-group.is-revenue .stat-card:first-child .stat-value")?.textContent.includes("82.745.999"));
    assert.match(await totalCard.innerText(), /Tổng doanh thu/);
    assert.match(await totalCard.innerText(), /82\.745\.999/);
    const contrast = await totalCard.locator(".stat-value").evaluate((element) => getComputedStyle(element).color);
    assert.notEqual(contrast, "rgb(255, 255, 255)", "the total is not white on a white card");
    assert.equal(await totalCard.locator(".stat-icon").count(), 1);
  } finally {
    await page.close();
  }
});
