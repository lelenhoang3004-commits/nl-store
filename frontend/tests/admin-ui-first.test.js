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

test("admin router shows the next route frame while its lazy module is loading", async () => {
  const page = await openTestPage();
  try {
    await page.evaluate(async () => {
      const { createAdminRouter } = await import("/admin/router/router.js");
      const outlet = document.createElement("main");
      outlet.id = "router-outlet-test";
      document.body.append(outlet);
      window.__testRouter = createAdminRouter({
        routes: [
          { path: "previous", title: "Trang trước", requiresAuth: false, permissions: [], render: () => "Nội dung trước" },
          { path: "target", title: "Trang đích", requiresAuth: false, permissions: [], render: () => new Promise((resolve) => { window.__finishTargetRoute = resolve; }) }
        ],
        defaultPath: "previous",
        outlet
      });
      await window.__testRouter.start();
    });

    const navigation = page.evaluate(() => window.__testRouter.navigate("target"));
    await page.locator(".admin-route-pending h1").waitFor({ state: "visible" });
    assert.equal((await page.locator(".admin-route-pending h1").textContent()).trim(), "Trang đích");
    assert.equal(await page.locator("[data-router-page]").getByText("Nội dung trước", { exact: true }).count(), 0);
    await page.evaluate(() => window.__finishTargetRoute("Trang đích đã sẵn sàng"));
    await navigation;
    assert.equal(await page.locator("[data-router-page]").getByText("Trang đích đã sẵn sàng", { exact: true }).count(), 1);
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

test("admin login keeps its label stable and exposes busy state without a spinner", async () => {
  const page = await openTestPage();
  let releaseLogin;
  const loginGate = new Promise((resolve) => { releaseLogin = resolve; });
  await page.route("https://nl-store.onrender.com/api/v1/security/csrf-token", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data: { csrfToken: "mock-admin-csrf-token" } })
  }));
  await page.route("https://nl-store.onrender.com/api/v1/auth/login", async (route) => {
    await loginGate;
    await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ success: false, message: "Mock login rejected" }) });
  });

  try {
    const loginRequestPromise = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/auth/login"));
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      const { createLoginPage, initLoginPage } = await import("/admin/auth/auth.js");
      document.body.innerHTML = createLoginPage();
      initLoginPage();
      document.querySelector('[name="email"]').value = "admin@example.com";
      document.querySelector('[name="password"]').value = "MockPassword123!";
      window.__loginButtonLabel = document.querySelector("button[type='submit']").textContent.trim();
      document.querySelector("form").requestSubmit();
    });
    const loginRequest = await loginRequestPromise;
    assert.equal(loginRequest.headers()["x-csrf-token"], "mock-admin-csrf-token", "admin login sends the server-issued CSRF token");

    const loginButton = page.locator("button[type='submit']");
    await page.waitForFunction(() => document.querySelector("button[type='submit']")?.getAttribute("aria-busy") === "true");
    assert.equal(await loginButton.isDisabled(), true);
    assert.equal(await loginButton.getAttribute("aria-busy"), "true");
    assert.equal((await loginButton.textContent()).trim(), await page.evaluate(() => window.__loginButtonLabel));
    assert.equal(await loginButton.locator(".loading-spinner").count(), 0);

    releaseLogin();
    await page.locator(".toast-error").waitFor({ state: "visible" });
    assert.equal(await loginButton.isDisabled(), false);
    assert.equal(await loginButton.getAttribute("aria-busy"), null);
  } finally {
    releaseLogin();
    await page.close();
  }
});

test("admin refresh sends the server-issued CSRF token", async () => {
  const page = await openTestPage();
  let refreshRequest;
  await page.route("https://nl-store.onrender.com/api/v1/security/csrf-token", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data: { csrfToken: "mock-admin-csrf-token" } })
  }));
  await page.route("https://nl-store.onrender.com/api/v1/auth/refresh", async (route) => {
    refreshRequest = route.request();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { accessToken: "mock-refreshed-access-token" } })
    });
  });

  try {
    const refreshResponse = await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      localStorage.setItem("fashion_admin_refresh_token", "mock-refresh-token");
      const { refreshAdminTokens } = await import("/admin/services/api/admin-refresh-coordinator.js?v=20261202-csrf-v1");
      return refreshAdminTokens();
    });
    assert.equal(refreshResponse.accessToken, "mock-refreshed-access-token");
    assert.equal(refreshRequest?.headers()["x-csrf-token"], "mock-admin-csrf-token");
    assert.equal(refreshRequest?.postDataJSON().audience, "admin");
  } finally {
    await page.close();
  }
});

test("admin demo auth actions do not fake email, password change, reset, or unlock success", async () => {
  const actions = [
    { create: "createForgotPasswordPage", init: "initForgotPasswordPage", values: { email: "admin@example.com" }, message: "chưa gửi email hoặc OTP" },
    { create: "createResetPasswordPage", init: "initResetPasswordPage", values: { otp: "123456", password: "MockPassword123!", confirmPassword: "MockPassword123!" }, message: "mật khẩu chưa thay đổi" },
    { create: "createChangePasswordPage", init: "initChangePasswordPage", values: { currentPassword: "CurrentPassword123!", password: "ChangedPassword123!", confirmPassword: "ChangedPassword123!" }, message: "mật khẩu chưa thay đổi" },
    { create: "createLockScreenPage", init: "initLockScreenPage", values: { password: "MockPassword123!" }, message: "chưa được kiểm tra" }
  ];

  for (const action of actions) {
    const page = await openTestPage();
    try {
      await page.evaluate(async ({ createName, initName, values }) => {
        const auth = await import("/admin/auth/auth.js");
        document.body.innerHTML = auth[createName]();
        auth[initName]();
        for (const [name, value] of Object.entries(values)) document.querySelector(`[name="${name}"]`).value = value;
        window.__demoButton = document.querySelector("button[type='submit']");
        window.__demoButtonLabel = window.__demoButton.textContent.trim();
        window.__demoClickStartedAt = performance.now();
        document.querySelector("form").requestSubmit();
        window.__demoClickElapsed = performance.now() - window.__demoClickStartedAt;
      }, { createName: action.create, initName: action.init, values: action.values });

      const infoToast = page.locator(".toast-info");
      await infoToast.waitFor({ state: "visible" });
      assert.ok((await infoToast.textContent()).includes(action.message));
      assert.ok(await page.evaluate(() => window.__demoClickElapsed < 100), `${action.init} should respond without a fake timer`);
      assert.equal(await page.locator(".toast-success").count(), 0, `${action.init} must not claim an unperformed operation succeeded`);
      assert.equal(await page.locator("button[type='submit'] .loading-spinner").count(), 0);
      assert.equal((await page.locator("button[type='submit']").textContent()).trim(), await page.evaluate(() => window.__demoButtonLabel));
    } finally {
      await page.close();
    }
  }
});

test("admin product create opens immediately and saves without changing the button label", async () => {
  const page = await openTestPage();
  let releaseCreate;
  let releaseCategories;
  let createPayload;
  const createGate = new Promise((resolve) => { releaseCreate = resolve; });
  const categoriesGate = new Promise((resolve) => { releaseCategories = resolve; });
  await page.route("https://nl-store.onrender.com/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/categories")) {
      await categoriesGate;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { categories: [{ id: 5, name: "Mock category", status: "active" }] }, meta: { pagination: { page: 1, totalPages: 1, total: 1 } } }) });
    }
    if (url.pathname.endsWith("/security/csrf-token")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "mock-admin-csrf-token" } }) });
    }
    if (url.pathname.endsWith("/admin/products") && request.method() === "POST") {
      assert.equal(request.headers()["x-csrf-token"], "mock-admin-csrf-token", "admin product writes include the CSRF token");
      createPayload = request.postDataJSON();
      await createGate;
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, data: { product: { id: 7, ...createPayload } } }) });
    }
    if (url.pathname.endsWith("/admin/products")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ success: false, message: "Unexpected mock API request" }) });
  });

  try {
    const categoriesRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/categories"));
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      localStorage.setItem("fashion_admin_access_token", "local-mock-token");
      localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "Mock Admin", email: "admin@example.com", role: "ADMIN" }));
      const products = await import("/admin/products/products.js");
      const root = document.createElement("main");
      root.innerHTML = await products.createProductsPage({ route: { params: {} } });
      document.body.append(root);
      products.initProductsPage(root, { params: {} });
    });
    await categoriesRequest;
    await page.locator("[data-product-rows]").getByText("Không có sản phẩm phù hợp.").waitFor({ state: "visible" });
    await page.evaluate(() => {
      const createButton = document.querySelector("[data-product-create]");
      const startedAt = performance.now();
      createButton.click();
      window.__productModalOpenMs = performance.now() - startedAt;
    });

    await page.locator("[data-product-form]").waitFor({ state: "visible" });
    assert.ok(await page.evaluate(() => window.__productModalOpenMs < 100), "create modal should open directly from already-rendered admin UI");
    assert.equal(await page.locator("[name='category_id'] option").count(), 1, "modal opens without waiting for the category request");
    releaseCategories();
    await page.waitForFunction(() => document.querySelectorAll("[name='category_id'] option").length === 2);
    assert.equal(await page.locator("[name='category_id'] option").nth(1).textContent(), "Mock category");
    await page.locator("[name='name']").fill("QA mock product");
    await page.locator("[name='sku']").fill("QA-MOCK-7");
    const submit = page.locator("[data-product-submit]");
    const label = (await submit.textContent()).trim();
    const createRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/admin/products") && request.method() === "POST");
    await submit.click();
    await createRequest;
    assert.equal(await submit.isDisabled(), true);
    assert.equal(await submit.getAttribute("aria-busy"), "true");
    assert.equal((await submit.textContent()).trim(), label);
    assert.equal(await submit.locator(".fa-spinner, .loading-spinner").count(), 0);
    assert.equal(createPayload.rating_average, undefined, "product forms cannot assign customer review scores");

    releaseCreate();
    await page.locator(".toast-success").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-product-form]").count(), 0);
  } finally {
    releaseCreate();
    releaseCategories();
    await page.close();
  }
});

test("product editor configures a transparent variant fitting asset with direct drag and resize", async () => {
  const page = await openTestPage();
  const apiBase = "https://nl-store.onrender.com/api/v1";
  const variants = [
    { id: 6121, sku: "FIT-612-S-BLK", color: "Đen", size: "S", price: 250000, stock: 4, status: "active" },
    { id: 6122, sku: "FIT-612-M-BLK", color: "Đen", size: "M", price: 250000, stock: 3, status: "active" }
  ];
  let savedPayload;
  let updatedPayload;
  let deletedAsset = false;
  const createdAssets = [];
  await page.route("https://nl-store.onrender.com/uploads/**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><rect width='20' height='20' fill='#3575e8'/></svg>" }));
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/security/csrf-token")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { csrfToken: "tryon-csrf-token" } }) });
    if (url.pathname.endsWith("/categories")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { categories: [] } }) });
    if (url.pathname.endsWith("/uploads/images") && request.method() === "POST") return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, data: { url: "https://nl-store.onrender.com/uploads/images/fitting-shirt.png", fileName: "fitting-shirt.png", extension: ".png" } }) });
    if (url.pathname.endsWith("/admin/products/612/try-on-assets") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { items: [] } }) });
    if (url.pathname.endsWith("/admin/products/612/try-on-assets") && request.method() === "POST") {
      savedPayload = request.postDataJSON();
      createdAssets.push(savedPayload);
      const id = createdAssets.length === 1 ? 7612 : createdAssets.length === 2 ? 7613 : 7614;
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ success: true, data: { content: { id, ...savedPayload } } }) });
    }
    if (url.pathname.endsWith("/admin/products/612/try-on-assets/7612") && request.method() === "PATCH") {
      updatedPayload = request.postDataJSON();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { content: { id: 7612, ...updatedPayload } } }) });
    }
    if (url.pathname.endsWith("/admin/products/612/try-on-assets/7612") && request.method() === "DELETE") { deletedAsset = true; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { content: { id: 7612, deleted: true } } }) }); }
    if (url.pathname.endsWith("/admin/products/612/variants")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { variants } }) });
    if (url.pathname.endsWith("/admin/products/612") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { product: { id: 612, name: "Áo sơ mi công sở", sku: "FIT-612", categoryName: "Áo nữ", price: 250000, salePrice: null, stock: 7, status: "active", variants } } }) });
    if (url.pathname.endsWith("/admin/products") && request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { items: [{ id: 612, name: "Áo sơ mi công sở", sku: "FIT-612", categoryName: "Áo nữ", price: 250000, salePrice: null, stock: 7, status: "active" }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } } }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: {} }) });
  });
  try {
    await page.addStyleTag({ url: `${frontendServer.baseUrl}/admin/products/products.css` });
    await page.evaluate(async () => {
      window.FASHION_API_BASE_URL = "https://nl-store.onrender.com/api/v1";
      localStorage.setItem("fashion_admin_access_token", "tryon-admin-token");
      localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "Admin", role: "ADMIN" }));
      const products = await import("/admin/products/products.js?v=product-tryon-test");
      const root = document.createElement("main"); root.innerHTML = await products.createProductsPage({ route: { params: {} } }); document.body.append(root); products.initProductsPage(root, { params: {} });
    });
    await page.locator("[data-product-edit='612']").waitFor({ state: "visible" });
    await page.locator("[data-product-edit='612']").click();
    await page.locator("[data-product-tryon]").waitFor({ state: "visible" });
    assert.equal(await page.locator("[data-tryon-save-note]").count(), 1);
    assert.equal((await page.locator("[data-product-submit]").textContent()).trim(), "Lưu thông tin sản phẩm", "the product save action is clearly distinct from the try-on asset save action");
    await page.locator("[data-tryon-variant] option[value='6121']").waitFor({ state: "attached" });
    await page.locator("[data-tryon-variant]").selectOption("6121");
    assert.equal(await page.locator("[data-tryon-zone]").inputValue(), "top", "the editor suggests the body region from the product category");
    assert.equal(await page.locator("[data-tryon-save]").isDisabled(), true, "an unconfigured variant cannot publish an image");
    const transparentPng = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 8; canvas.height = 8; const context = canvas.getContext("2d"); context.fillStyle = "#101010"; context.fillRect(2, 2, 4, 4); return canvas.toDataURL("image/png").split(",")[1]; });
    await page.locator("[data-tryon-file]").setInputFiles({ name: "shirt-fitting.png", mimeType: "image/png", buffer: Buffer.from(transparentPng, "base64") });
    await page.locator("[data-tryon-save]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-tryon-save]")?.disabled === false);
    assert.equal(await page.locator("[data-tryon-move] image").getAttribute("href"), "https://nl-store.onrender.com/uploads/images/fitting-shirt.png");
    assert.equal(await page.locator("[data-tryon-x]").inputValue(), "26", "the transparent cutout is centered and automatically sized for the selected body zone");
    assert.equal(await page.locator("[data-tryon-width]").inputValue(), "48", "the fitting asset is automatically scaled to the torso width");
    assert.equal(await page.locator("[data-tryon-height]").inputValue(), "24.8", "the automatic fit preserves the cropped asset aspect ratio");
    await page.locator("[data-tryon-zone]").selectOption("head");
    assert.equal(await page.locator("[data-tryon-width]").inputValue(), "17.4", "head accessories are reduced to the mannequin head anchor");
    assert.equal(await page.locator("[data-tryon-height]").inputValue(), "9", "head accessories stay inside the head fitting height");
    await page.locator("[data-tryon-zone]").selectOption("top");
    await page.locator("[data-tryon-move] image").scrollIntoViewIfNeeded();
    const beforeMove = await page.locator("[data-tryon-x]").inputValue();
    const imageBox = await page.locator("[data-tryon-move] image").boundingBox();
    await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2);
    await page.mouse.down(); await page.mouse.move(imageBox.x + imageBox.width / 2 + 12, imageBox.y + imageBox.height / 2 + 8); await page.mouse.up();
    assert.notEqual(await page.locator("[data-tryon-x]").inputValue(), beforeMove, "dragging the transparent layer changes its stored x coordinate");
    const beforeResize = await page.locator("[data-tryon-width]").inputValue();
    const handleBox = await page.locator("[data-tryon-resize]").boundingBox();
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2); await page.mouse.down();
    await page.mouse.move(handleBox.x + handleBox.width / 2 + 10, handleBox.y + handleBox.height / 2 + 8); await page.mouse.up();
    assert.notEqual(await page.locator("[data-tryon-width]").inputValue(), beforeResize, "dragging the corner handle resizes the layer");
    await page.locator("[data-tryon-save]").click();
    await page.waitForFunction(() => document.querySelector("[data-tryon-status]")?.textContent.includes("Đã lưu"));
    assert.equal(savedPayload.type, "mix_match_tryon");
    assert.equal(savedPayload.status, "published");
    assert.deepEqual(savedPayload.content, { productId: 612, variantId: 6121, gender: "male", zone: "top", imageAspect: 1, x: Number(await page.locator("[data-tryon-x]").inputValue()), y: Number(await page.locator("[data-tryon-y]").inputValue()), width: Number(await page.locator("[data-tryon-width]").inputValue()), height: Number(await page.locator("[data-tryon-height]").inputValue()), rotation: 0, zIndex: 20 });
    await page.locator("[data-tryon-x]").fill("31");
    await page.locator("[data-tryon-save]").click();
    await page.waitForFunction(() => document.querySelector("[data-tryon-status]")?.textContent.includes("Đã lưu"));
    assert.equal(updatedPayload.content.x, 31, "editing an existing fitting configuration updates that exact asset");
    await page.locator("[data-tryon-variant]").selectOption("6122");
    assert.equal(await page.locator("[data-tryon-save]").isDisabled(), true, "another size does not accidentally reuse the first variant asset");
    await page.locator("[data-tryon-variant]").selectOption("6121");
    await page.locator("[data-tryon-clone-variant]").selectOption("6122");
    const cloneSave = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/admin/products/612/try-on-assets"));
    await page.locator("[data-tryon-clone]").click();
    await cloneSave;
    assert.equal(createdAssets[1]?.content.variantId, 6122, "the clone action publishes the configured image to the selected product variant");
    await page.locator("[data-tryon-gender]").selectOption("female");
    assert.equal(await page.locator("[data-tryon-save]").isDisabled(), true, "male assets do not leak into the female model");
    await page.locator("[data-tryon-gender]").selectOption("male");
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator("[data-tryon-delete]").click();
    await page.waitForFunction(() => document.querySelector("[data-tryon-status]")?.textContent.includes("Chưa có ảnh"));
    assert.equal(deletedAsset, true, "removal goes through the product-scoped asset API");
    await page.locator("[data-tryon-batch-file]").setInputFiles({ name: "second-size-fitting.png", mimeType: "image/png", buffer: Buffer.from(transparentPng, "base64") });
    await page.locator("[data-tryon-batch-row]").waitFor({ state: "visible" });
    await page.locator("[data-tryon-batch-row] [data-batch-field='variant']").selectOption("6121");
    const batchSave = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/admin/products/612/try-on-assets"));
    await page.locator("[data-tryon-batch-save]").click();
    await batchSave;
    await page.waitForFunction(() => document.querySelector("[data-tryon-batch-row] span")?.textContent.includes("Đã lưu"));
    assert.equal(createdAssets[2]?.content.variantId, 6121, "batch upload stores the selected variant association");
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileLayout = await page.locator(".admin-tryon-layout").evaluate((layout) => ({
      columns: getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/).length,
      sectionWidth: layout.closest("[data-product-tryon]").clientWidth,
      sectionScrollWidth: layout.closest("[data-product-tryon]").scrollWidth,
      overflow: [...layout.closest("[data-product-tryon]").querySelectorAll("*")].filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => ({ selector: node.className?.baseVal || node.className || node.tagName, client: node.clientWidth, scroll: node.scrollWidth }))
    }));
    assert.equal(mobileLayout.columns, 1, "the editor stacks its controls and preview on mobile");
    assert.ok(mobileLayout.sectionScrollWidth <= mobileLayout.sectionWidth + 1, `the fitting editor does not create mobile horizontal overflow: ${JSON.stringify(mobileLayout)}`);
  } finally { await page.close(); }
});
