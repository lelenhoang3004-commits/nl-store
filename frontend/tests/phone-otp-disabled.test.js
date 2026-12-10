import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let browser;
let server;

before(async () => {
  server = await startFrontendTestServer();
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

test("customer login keeps password and OAuth options while hiding Phone OTP", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/api/v1/**", (route) => route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ success: false, error: { code: "ACCESS_TOKEN_REQUIRED" } })
    }));
    await page.goto(`${server.baseUrl}/customer/#login`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-login-form]").waitFor();

    assert.equal(await page.locator('[data-login-form] [name="email"]').count(), 1);
    assert.equal(await page.locator('[data-login-form] [name="password"]').count(), 1);
    assert.equal(await page.locator('[data-login-form] [data-oauth="google"]').count(), 1);
    assert.equal(await page.locator('[data-login-form] a[href="#phone-login"]').count(), 0);
  } finally {
    await page.close();
  }
});

test("direct Phone OTP route does not render an OTP form or claim a code was sent", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/api/v1/**", (route) => route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ success: false, error: { code: "ACCESS_TOKEN_REQUIRED" } })
    }));
    await page.goto(`${server.baseUrl}/customer/#phone-login`, { waitUntil: "domcontentloaded" });

    await page.getByText("Đăng nhập bằng OTP điện thoại hiện chưa khả dụng").waitFor();
    assert.equal(await page.locator("[data-phone-form]").count(), 0);
    assert.equal(await page.getByText("Mã OTP đã được gửi.").count(), 0);
    assert.equal(await page.locator(".customer-page-shell a[href='#login']").count(), 1);
  } finally {
    await page.close();
  }
});
