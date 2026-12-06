import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let server;

before(async () => {
  server = await startFrontendTestServer();
  const candidates = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean);
  const executablePath = candidates.find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

test("customer tier header reports API failures, retries, and refreshes after account switch", async () => {
  const context = await browser.newContext();
  let tierCalls = 0;
  await context.addInitScript(() => {
    window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
    localStorage.setItem("fashion-customer-access-token", "test-customer-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 10, name: "Customer One" }));
  });
  await context.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/rewards/tier")) {
      tierCalls += 1;
      if (tierCalls === 1) {
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ success: false, message: "Unavailable" }) });
      }
      const tier = tierCalls === 2 ? "diamond" : "member";
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { account: { tier, tierName: tier, lifetimeSpend: tier === "diamond" ? 10_896_000 : 0, nextTier: null, progressPercent: tier === "diamond" ? 100 : 0 } } })
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
  });

  const page = await context.newPage();
  try {
    await page.route("**/assets/js/customer-layout.js*", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      const { createCustomerHeader, initCustomerHeader } = await import(new URL("./components/header/header.js?v=20261206-customer-tier-badge-v4", location.href).href);
      const root = document.createElement("div");
      root.innerHTML = createCustomerHeader({ id: 10, name: "Customer One" }, { items: [], totalQuantity: 0 });
      document.body.append(root);
      initCustomerHeader(root, { onLogout() {} });
    });

    await page.locator("[data-popover-toggle='user']").last().click();
    await page.locator("[data-customer-tier-retry]").waitFor({ state: "visible" });
    assert.match(await page.locator("[data-customer-tier-badge]").last().innerText(), /Không tải được hạng/);
    assert.equal(tierCalls, 1);

    await page.locator("[data-customer-tier-retry]").click();
    await page.locator("[data-customer-tier-badge]").last().getByText("Hạng Kim cương").waitFor();
    assert.equal(tierCalls, 2);

    await page.evaluate(() => {
      localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 12, name: "Customer Two" }));
      window.dispatchEvent(new CustomEvent("fashion-customer-auth-changed", { detail: { reason: "login" } }));
    });
    await page.locator("[data-customer-tier-badge]").last().getByText("Hạng Thành viên").waitFor();
    assert.equal(tierCalls, 3);
  } finally {
    await context.close();
  }
});
