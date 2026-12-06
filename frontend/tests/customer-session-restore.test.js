import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let server;

before(async () => {
  server = await startFrontendTestServer();
  const executablePath = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean).find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

test("customer restores a session-scoped login in a new tab using its refresh cookie", async () => {
  const context = await browser.newContext();
  let refreshCalls = 0;
  await context.addInitScript(() => {
    window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
    localStorage.setItem("fashion_auth_session", "true");
    localStorage.setItem("fashion-customer-remember", "0");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 71, name: "Khách hàng" }));
  });
  await context.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/security/csrf-token")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "session-test-csrf" } }) });
    }
    if (pathname.endsWith("/auth/refresh")) {
      refreshCalls += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        success: true,
        data: { accessToken: "restored-session-token", user: { id: 71, name: "Khách hàng" } }
      }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
  });

  const page = await context.newPage();
  try {
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => sessionStorage.getItem("fashion-customer-session-access-token") === "restored-session-token");
    assert.equal(refreshCalls, 1);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("fashion-customer-user")).id), 71);
  } finally {
    await context.close();
  }
});
