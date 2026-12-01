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

async function openTestPage() {
  const page = await browser.newPage();
  await page.route("**/__ui-first-test__", (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><html lang='vi'><head><meta charset='utf-8'></head><body></body></html>"
  }));
  await page.goto(`${frontendServer.baseUrl}/__ui-first-test__`);
  return page;
}

test("admin modal calls the save handler immediately without a spinner or false success", async () => {
  const page = await openTestPage();
  try {
    await page.evaluate(async () => {
      const { openModal } = await import("/admin/components/modal/modal.js");
      window.__saveCalls = 0;
      window.__rejectSave = null;
      window.__releaseSave = null;
      openModal({
        title: "Mock save",
        body: "<p>Local UI regression.</p>",
        successMessage: "Mock saved",
        onSave: async () => {
          window.__saveCalls += 1;
          window.__saveStartedAt = performance.now();
          if (window.__saveCalls === 1) {
            await new Promise((resolve, reject) => {
              window.__releaseSave = resolve;
              window.__rejectSave = reject;
            });
            throw new Error("Mock backend failure");
          }
          await new Promise((resolve) => { window.__releaseSave = resolve; });
        }
      });
    });

    const saveButton = page.locator("[data-modal-save]");
    await saveButton.waitFor({ state: "visible" });
    const label = (await saveButton.textContent()).trim();
    const clickStartedAt = await page.evaluate(() => {
      const startedAt = performance.now();
      document.querySelector("[data-modal-save]").click();
      return startedAt;
    });
    await page.waitForFunction(() => window.__saveCalls === 1, { timeout: 500 });
    const handlerStartedAt = await page.evaluate(() => window.__saveStartedAt || performance.now());
    assert.ok(handlerStartedAt - clickStartedAt < 100, `the API handler should start within the UI response target (${handlerStartedAt - clickStartedAt}ms)`);
    assert.equal(await saveButton.isDisabled(), true);
    assert.equal(await saveButton.getAttribute("aria-busy"), "true");
    assert.equal((await saveButton.textContent()).trim(), label, "the save label stays stable while the request runs");
    assert.equal(await saveButton.locator(".loading-spinner").count(), 0);
    await page.waitForTimeout(40);
    assert.equal(await page.locator(".toast-success").count(), 0, "success waits for backend confirmation");

    await page.evaluate(() => window.__rejectSave(new Error("Mock backend failure")));
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(await saveButton.isDisabled(), false, "a failed write restores the action");
    assert.equal(await saveButton.getAttribute("aria-busy"), null);
    assert.equal(await page.locator(".toast-success").count(), 0);

    await saveButton.click();
    await page.waitForFunction(() => window.__saveCalls === 2);
    assert.equal(await saveButton.isDisabled(), true);
    await page.evaluate(() => window.__releaseSave());
    await page.locator(".toast-success").waitFor({ state: "visible" });
    assert.equal((await page.locator(".toast-success p").textContent()).trim(), "Mock saved");
  } finally {
    await page.close();
  }
});

test("admin category form opens while optional parent-category data loads in the background", async () => {
  const page = await openTestPage();
  let releaseParentCategories;
  let parentCategoriesRequested = false;
  const parentCategoriesGate = new Promise((resolve) => { releaseParentCategories = resolve; });
  await page.route("https://nl-store.onrender.com/api/v1/admin/categories**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const categories = requestUrl.searchParams.get("limit") === "100"
      ? [{ id: 1, name: "Áo", status: "active" }, { id: 2, name: "Phụ kiện", status: "active" }]
      : [{ id: 1, name: "Áo", status: "active" }];
    if (requestUrl.searchParams.get("limit") === "100") {
      parentCategoriesRequested = true;
      await parentCategoriesGate;
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { categories }, meta: { pagination: { page: 1, totalPages: 1, total: categories.length } } })
    });
  });

  try {
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      localStorage.setItem("fashion_admin_access_token", "local-mock-token");
      const { initCategoriesPage } = await import("/admin/categories/categories.js");
      const root = document.createElement("main");
      root.innerHTML = `
        <button type="button" data-category-create>Thêm danh mục</button>
        <span data-category-summary="total"></span>
        <span data-category-summary="active"></span>
        <span data-category-summary="hidden"></span>
        <div data-categories-table></div>
      `;
      document.body.append(root);
      await initCategoriesPage(root);
    });

    await page.locator("[data-category-create]").click();
    await page.locator("[data-category-form]").waitFor({ state: "visible", timeout: 700 });
    assert.equal(parentCategoriesRequested, true, "the parent list request runs alongside the open modal");
    assert.equal(await page.locator("[data-category-form] select[name='parentId'] option").count(), 2, "the already available page data is shown immediately");

    releaseParentCategories();
    await page.waitForFunction(() => document.querySelectorAll("[data-category-form] select[name='parentId'] option").length === 3);
    assert.equal(await page.locator("[data-category-form] select[name='parentId'] option").nth(2).textContent(), "Phụ kiện");
  } finally {
    releaseParentCategories();
    await page.close();
  }
});
