import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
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
  try {
    await browser?.close();
  } finally {
    await frontendServer?.close();
  }
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("Google OAuth enters home without waiting for profile, cart, or wishlist reads", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(5000);

  const cartGate = deferred();
  const wishlistGate = deferred();
  const profileGate = deferred();
  const cartStarted = deferred();
  const wishlistStarted = deferred();
  let profileReads = 0;
  const user = { id: 999, name: "OAuth shopper", fullName: "OAuth shopper", email: "oauth@example.invalid" };
  const encodedUser = Buffer.from(JSON.stringify(user)).toString("base64url");
  const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI5OTkifQ.signature";
  const callback = new URL(`${frontendServer.baseUrl}/customer/index.html`);
  callback.hash = `auth-callback?${new URLSearchParams({ token, user: encodedUser, provider: "google" })}`;

  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/auth/me")) {
      profileReads += 1;
      await profileGate.promise;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { user } }) });
    }
    if (url.pathname.endsWith("/cart") && request.method() === "GET") {
      cartStarted.resolve();
      await cartGate.promise;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { cart: { items: [], totalQuantity: 0 } } }) });
    }
    if (url.pathname.endsWith("/wishlist") && request.method() === "GET") {
      wishlistStarted.resolve();
      await wishlistGate.promise;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { wishlist: [], total: 0 } }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });

  try {
    await page.goto(callback.toString(), { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => location.hash === "#home");
    await page.locator(".toast-success").waitFor({ state: "visible" });
    await Promise.all([cartStarted.promise, wishlistStarted.promise]);

    assert.equal(profileReads, 0, "OAuth callback payload should avoid a blocking /auth/me check");
    assert.match(await page.locator("#customer-main").innerText(), /N&L|Thời trang|Sản phẩm/i);
  } finally {
    cartGate.resolve();
    wishlistGate.resolve();
    profileGate.resolve();
    await context.close();
  }
});
