import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const API_BASE_URL = "https://nl-store.onrender.com/api/v1";
let server;
let browser;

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

test("return decision buttons stay inside the detail dialog and submit the review", async () => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const now = Date.now();
  const user = { id: 8, name: "QA Admin", fullName: "QA Admin", email: "admin@example.invalid", role: "ADMIN" };
  const session = {
    user,
    accessToken: "qa-admin-token",
    remember: false,
    createdAt: now,
    lastActivityAt: now,
    tokenExpiresAt: now + 10 * 60 * 1000,
    idleExpiresAt: now + 24 * 60 * 60 * 1000,
    refreshExpiresAt: now + 7 * 24 * 60 * 60 * 1000,
    expiresAt: now + 7 * 24 * 60 * 60 * 1000
  };
  await context.addInitScript(({ userData, sessionData, apiBaseUrl }) => {
    window.FASHION_API_BASE_URL = apiBaseUrl;
    localStorage.setItem("fashion_admin_access_token", sessionData.accessToken);
    localStorage.setItem("fashion_access_token", sessionData.accessToken);
    localStorage.setItem("fashion_admin_user", JSON.stringify(userData));
    localStorage.setItem("fashion_user", JSON.stringify(userData));
    localStorage.setItem("fashion_admin_session", JSON.stringify(sessionData));
  }, { userData: user, sessionData: session, apiBaseUrl: API_BASE_URL });

  let requestStatus = "requested";
  let decisionBody = null;
  const baseRequest = {
    id: 41,
    requestCode: "RT-QA-41",
    orderCode: "ORD-QA-41",
    customerName: "Khách kiểm thử",
    customerPhone: "0900000000",
    customerEmail: "customer@example.invalid",
    requestType: "refund",
    status: requestStatus,
    reasonCode: "size",
    customerNote: "Sản phẩm không vừa.",
    paymentMethod: "COD",
    paymentStatus: "paid",
    paidAmount: 200000,
    grandTotal: 200000,
    requestedAt: new Date().toISOString(),
    shippingAddress: { detailAddress: "Địa chỉ kiểm thử", wardName: "Phường 1", provinceName: "Cần Thơ" },
    items: [{ id: 51, productName: "Áo kiểm thử", productSku: "QA-51", size: "M", color: "Đen", quantityRequested: 1, quantityApproved: requestStatus === "requested" ? 0 : 1, quantityReceived: 0, quantityRestockable: 0, imageUrl: null }],
    media: [],
    events: [{ type: "requested", to: "requested", actorName: "Khách kiểm thử", createdAt: new Date().toISOString(), note: "size" }],
    tasks: [],
    refunds: []
  };

  await context.route(`${API_BASE_URL}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    let data = {};

    if (path === "/security/csrf-token") data = { csrfToken: "qa-csrf-token" };
    else if (path === "/returns/admin/dashboard") data = { stats: { requested: requestStatus === "requested" ? 1 : 0, inProgress: 0, completedRefundAmount: 0, resolved: 0 } };
    else if (path === "/returns/admin/shippers") data = { items: [] };
    else if (path === "/returns/admin" && request.method() === "GET") {
      data = { items: [{ id: 41, requestCode: "RT-QA-41", orderCode: "ORD-QA-41", customerName: "Khách kiểm thử", customerPhone: "0900000000", requestType: "refund", status: requestStatus, itemCount: 1, requestedAt: baseRequest.requestedAt }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } };
    } else if (path === "/returns/admin/41" && request.method() === "GET") {
      data = { request: { ...baseRequest, status: requestStatus, items: [{ ...baseRequest.items[0], quantityApproved: requestStatus === "requested" ? 0 : 1 }] } };
    } else if (path === "/returns/admin/41/decision" && request.method() === "POST") {
      decisionBody = request.postDataJSON();
      requestStatus = decisionBody.decision === "approve" ? "approved" : "rejected";
      data = { request: { ...baseRequest, status: requestStatus } };
    } else if (path === "/notifications") data = { notifications: [], unreadCount: 0 };

    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  const page = await context.newPage();
  try {
    await page.goto(`${server.baseUrl}/admin/#returns`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-return-open="41"]').first().waitFor({ state: "visible" });
    await page.locator('[data-return-open="41"]').first().click();
    await page.locator(".returns-modal").waitFor({ state: "visible" });
    await page.getByRole("button", { name: /Từ chối/ }).click();
    await page.locator("[data-return-reject-form] textarea").waitFor({ state: "visible" });
    assert.equal(await page.locator(".returns-modal").isVisible(), true);
    await page.getByRole("button", { name: /Quay lại/ }).click();
    await page.getByRole("button", { name: /Duyệt yêu cầu/ }).click();

    await page.waitForFunction(() => document.querySelector(".returns-status.is-approved"));
    assert.deepEqual(decisionBody, { decision: "approve", note: "" });
    assert.equal(await page.locator(".returns-modal").isVisible(), true);
    assert.match(await page.locator(".returns-header-tags").innerText(), /Đã duyệt/);
  } finally {
    await context.close();
  }
});
