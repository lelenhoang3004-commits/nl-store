import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let baseUrl = process.env.RESPONSIVE_BASE_URL?.replace(/\/$/, "") || "";
const screenshotDir = process.env.RESPONSIVE_SCREENSHOT_DIR || "";
const widths = [160, 180, 192, 200, 240, 280, 320, 360, 375, 390, 393, 412, 414, 430, 480, 600, 768, 800, 820, 834, 1024, 1194, 1280, 1366, 1440, 1536, 1600, 1920, 2560, 3440, 3840];
const screenshotWidths = [200, 320, 390, 430, 768, 834, 1024, 1366, 1440, 1920, 2560, 3440, 3840];
const routes = [
  ["customer home", "/customer/"],
  ["customer products", "/customer/#products"],
  ["customer product detail", "/customer/#product-detail/1"],
  ["customer cart", "/customer/#cart"],
  ["customer checkout", "/customer/#checkout"],
  ["customer order history", "/customer/#orders"],
  ["customer profile", "/customer/#profile"],
  ["customer login", "/customer/#login"],
  ["customer registration", "/customer/#register"],
  ["customer forgot password", "/customer/#forgot-password"],
  ["admin login", "/admin/#login"],
  ["admin forgot password", "/admin/#forgot-password"],
  ["admin dashboard route", "/admin/#dashboard"],
  ["admin product route", "/admin/#products"],
  ["admin order route", "/admin/#orders"]
];

let browser;
let frontendServer;
before(async () => {
  if (!baseUrl) {
    frontendServer = await startFrontendTestServer();
    baseUrl = frontendServer.baseUrl;
  }
  const engine = process.env.RESPONSIVE_BROWSER === "webkit" ? webkit : chromium;
  const browserOptions = {};
  if (engine === chromium) {
    const chromeCandidates = [
      process.env.CHROMIUM_PATH,
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
    ].filter(Boolean);
    const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
    if (executablePath) browserOptions.executablePath = executablePath;
  }
  browser = await engine.launch({ headless: true, ...browserOptions });
});
after(async () => {
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

for (const [name, route] of routes) {
  test(`${name} has no page-level horizontal overflow at supported widths`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    try {
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.route("https://nl-store.onrender.com/**", (route) => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { products: [], categories: [], product: null, pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 } } })
      }));
      await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(250);

      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          pageWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
        }));
        assert.ok(
          dimensions.pageWidth <= dimensions.clientWidth + 1,
          `${name} at ${width}px scrolls horizontally (${dimensions.pageWidth}px > ${dimensions.clientWidth}px)`
        );

        if (screenshotDir && screenshotWidths.includes(width) && ["customer home", "customer login", "admin login"].includes(name)) {
          await mkdir(screenshotDir, { recursive: true });
          await page.screenshot({ path: path.join(screenshotDir, `${name.replaceAll(" ", "-")}-${width}.jpg`), type: "jpeg", quality: 76, animations: "disabled" });
        }
      }

      assert.deepEqual(pageErrors, [], `${name} should not raise uncaught browser errors`);
    } finally {
      await page.close();
    }
  });
}

test("customer layout reflows after portrait-to-landscape resize", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      assert.ok(dimensions.scroll <= dimensions.client + 1, `layout overflows at ${viewport.width}x${viewport.height}`);
    }
  } finally {
    await page.close();
  }
});

test("store root takes visitors to the customer storefront", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) => url.pathname === "/customer/", { timeout: 5_000 });
    assert.equal(new URL(page.url()).pathname, "/customer/");
  } finally {
    await page.close();
  }
});

test("authenticated admin pages stay within the viewport from phone to desktop", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await context.addInitScript(() => {
      localStorage.setItem("fashion_admin_access_token", "responsive-mock-token");
      localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "QA Admin", email: "admin@example.invalid", role: "ADMIN" }));
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/v1/**", (route) => {
      const url = new URL(route.request().url());
      const section = url.searchParams.get("section");
      const data = url.pathname.endsWith("/admin/reports") ? {
        period: { dateFrom: "2026-11-05", dateTo: "2026-12-04" },
        ...(section === "overview" ? { overview: { revenue: 0, totalOrders: 0, completedOrders: 0, cancelledOrders: 0, paidCompletedOrders: 0 }, previous: { revenue: 0, totalOrders: 0, completedOrders: 0, cancelledOrders: 0, paidCompletedOrders: 0 }, trend: [], cost: null, purchases: null } : {}),
        ...(section === "products" ? { products: { bestSelling: [], slowSelling: [], byBrand: [], byCategory: [] }, customers: { top: [], total: 0, returning: 0, repeatRate: 0 }, inventory: [] } : {}),
        ...(section === "operations" ? { shipments: null, cod: null, returns: null } : {})
      } : {};
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    });

    const adminRoutes = [
      "dashboard", "categories", "products", "products/1", "users", "orders", "orders/1",
      "brands", "size-charts", "cms", "promotions", "support", "inventory", "suppliers", "shipping", "returns",
      "payments", "vouchers", "newsletter", "settings", "profile", "audit-log", "activity-timeline", "reports", "access-control"
    ];
    const adminWidths = [320, 360, 390, 430, 768, 1024, 1280, 1440];
    for (const route of adminRoutes) {
      await page.goto(`${baseUrl}/admin/#${route}`, { waitUntil: "domcontentloaded" });
      await page.locator("[data-router-page]").waitFor({ state: "visible" });
      await page.waitForTimeout(40);
      assert.notEqual(await page.locator("[data-router-page]").innerText(), "", `${route} should render its admin page`);
      if (route === "access-control") {
        assert.equal(await page.locator("#admin-users-title").textContent(), "Quản lý phân quyền");
        assert.equal(await page.locator("[data-user-filters] select[name='role']").inputValue(), "STAFF");
      }
      for (const width of adminWidths) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          pageWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
        }));
        assert.ok(dimensions.pageWidth <= dimensions.clientWidth + 1, `${route} overflows at ${width}px (${dimensions.pageWidth}px > ${dimensions.clientWidth}px)`);
        if (route === "categories" && width === 320) {
          const table = await page.locator(".admin-category-table-scroll").evaluate((element) => ({
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            right: element.getBoundingClientRect().right
          }));
          assert.ok(table.scrollWidth > table.clientWidth && table.right <= width, `category table must scroll inside its card on mobile: ${JSON.stringify(table)}`);
        }
      }
    }
    const sidebarGroups = await page.locator(".sidebar-group").evaluateAll((groups) => groups.map((group) => ({
      label: group.querySelector(".sidebar-group-title")?.textContent.trim(),
      items: [...group.querySelectorAll(".nav-item")].map((item) => item.dataset.page)
    })));
    assert.deepEqual(sidebarGroups.map((group) => group.label), [
      "Tổng quan",
      "Sản phẩm & kho hàng",
      "Đơn hàng & vận chuyển",
      "Khách hàng & marketing",
      "Hệ thống"
    ]);
    assert.ok(sidebarGroups[4].items.includes("access-control"));
    assert.ok(sidebarGroups[4].items.includes("audit-log"));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("mobile newsletter offer stays compact and scrolls inside its own card", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.route("**/api/v1/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { products: [], categories: [], brands: [], items: [], pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 } } })
    }));
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    const popup = page.locator("[data-newsletter-popup].is-open");
    await popup.waitFor({ state: "visible", timeout: 4_000 });
    const mobileLayout = await popup.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        width: rect.width,
        height: rect.height,
        maxHeight: parseFloat(style.maxHeight),
        overflowY: style.overflowY,
        cardContentFits: element.scrollWidth <= element.clientWidth,
        pageWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
      };
    });
    assert.ok(mobileLayout.height <= 300, `mobile offer card should stay compact: ${JSON.stringify(mobileLayout)}`);
    assert.equal(mobileLayout.overflowY, "auto");
    assert.ok(mobileLayout.cardContentFits, `offer content must not overflow its card: ${JSON.stringify(mobileLayout)}`);
    assert.ok(mobileLayout.pageWidth <= mobileLayout.clientWidth + 1, `offer must not create page overflow: ${JSON.stringify(mobileLayout)}`);

    await page.setViewportSize({ width: 320, height: 720 });
    const narrowFits = await popup.evaluate((element) => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().width <= document.documentElement.clientWidth);
    assert.ok(narrowFits, "newsletter offer should remain usable on a narrow phone");
  } finally {
    await page.close();
  }
});
