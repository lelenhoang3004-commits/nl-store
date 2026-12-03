import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const API_BASE_URL = "https://nl-store.onrender.com/api/v1";
let baseUrl = process.env.RESPONSIVE_BASE_URL?.replace(/\/$/, "") || "";
let frontendServer;
let browser;

before(async () => {
  if (!baseUrl) {
    frontendServer = await startFrontendTestServer();
    baseUrl = frontendServer.baseUrl;
  }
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

test("admin logout clears only the admin session and takes every admin tab to login before server response", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    const now = Date.now();
    const user = { id: 71, name: "QA Admin", fullName: "QA Admin", email: "admin@example.invalid", role: "ADMIN" };
    const session = {
      user,
      accessToken: "qa-admin-access-token",
      remember: false,
      createdAt: now,
      lastActivityAt: now,
      tokenExpiresAt: now + 10 * 60 * 1000,
      idleExpiresAt: now + 10 * 60 * 1000,
      refreshExpiresAt: now + 30 * 60 * 1000,
      expiresAt: now + 30 * 60 * 1000
    };
    localStorage.setItem("fashion_admin_access_token", session.accessToken);
    localStorage.setItem("fashion_access_token", session.accessToken);
    localStorage.setItem("fashion_admin_user", JSON.stringify(user));
    localStorage.setItem("fashion_user", JSON.stringify(user));
    localStorage.setItem("fashion_admin_session", JSON.stringify(session));
    localStorage.setItem("fashion-customer-access-token", "independent-customer-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 72, name: "Customer", email: "customer@example.invalid" }));
  });

  let releaseLogout;
  const logoutGate = new Promise((resolve) => { releaseLogout = resolve; });
  const logoutRequests = [];
  const [logoutPage, otherPage] = await Promise.all([context.newPage(), context.newPage()]);
  const installApiMock = async (page) => page.route(`${API_BASE_URL}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/logout")) {
      logoutRequests.push(route.request());
      await logoutGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
    }
    let data = {};
    if (url.pathname.endsWith("/security/csrf-token")) data = { csrfToken: "qa-csrf" };
    else if (url.pathname.endsWith("/notifications")) data = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/orders")) data = { orders: [] };
    else if (url.pathname.endsWith("/dashboard")) data = { totals: {}, sales: [], recentOrders: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });
  await Promise.all([installApiMock(logoutPage), installApiMock(otherPage)]);

  try {
    await Promise.all([
      logoutPage.goto(`${baseUrl}/admin/#dashboard`, { waitUntil: "domcontentloaded" }),
      otherPage.goto(`${baseUrl}/admin/#dashboard`, { waitUntil: "domcontentloaded" })
    ]);
    await Promise.all([
      logoutPage.locator("[data-dropdown-toggle='profile']").waitFor({ state: "visible" }),
      otherPage.locator("[data-dropdown-toggle='profile']").waitFor({ state: "visible" })
    ]);

    await logoutPage.evaluate(() => { window.location.hash = "#orders"; });
    await logoutPage.waitForFunction(() => window.location.hash === "#orders");
    await logoutPage.locator("[data-dropdown-toggle='profile']").click();
    await logoutPage.locator("[data-logout-trigger]").click();
    await logoutPage.locator("[data-confirm-ok]").click();
    await Promise.all([
      logoutPage.waitForFunction(() => window.location.hash === "#login"),
      otherPage.waitForFunction(() => window.location.hash === "#login")
    ]);
    await Promise.all([
      logoutPage.locator('[data-auth-form="login"]').waitFor({ state: "visible" }),
      otherPage.locator('[data-auth-form="login"]').waitFor({ state: "visible" })
    ]);
    assert.equal(logoutRequests.length, 1, "server revocation should be in flight while navigation completes");
    assert.equal(await logoutPage.evaluate(() => localStorage.getItem("fashion_admin_access_token")), null);
    assert.equal(await logoutPage.evaluate(() => localStorage.getItem("fashion_admin_session")), null);
    assert.equal(await logoutPage.evaluate(() => localStorage.getItem("fashion-customer-access-token")), "independent-customer-token");
    assert.equal(await otherPage.locator("[data-logout-trigger]").count(), 0);

    await logoutPage.goBack();
    await logoutPage.waitForFunction(() => window.location.hash === "#login");
    assert.equal(await logoutPage.locator('[data-auth-form="login"]').count(), 1, "Back must not restore the protected admin view");

    releaseLogout();
    await logoutPage.getByText("Đã đăng xuất khỏi trang quản trị.").waitFor({ state: "visible" });
  } finally {
    releaseLogout();
    await context.close();
  }
});
