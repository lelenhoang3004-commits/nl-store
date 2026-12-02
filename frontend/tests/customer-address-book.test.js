import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
const account = { id: 999, fullName: "QA shopper", name: "QA shopper", email: "qa@example.invalid", phone: "0901234567" };
const firstAddress = {
  id: 101,
  recipientName: "QA shopper",
  phone: account.phone,
  email: account.email,
  label: "home",
  detailAddress: "12 Nguyen Hue",
  provinceCode: "79",
  provinceName: "Ho Chi Minh",
  wardCode: "26732",
  wardName: "Con Dao",
  country: "Vietnam",
  isDefault: true
};
const secondAddress = {
  ...firstAddress,
  id: 102,
  recipientName: "QA recipient",
  phone: "0912345678",
  label: "office",
  detailAddress: "20 Le Loi",
  isDefault: false
};
const cart = {
  items: [{ id: 21, productId: 11, productName: "QA shirt", productImageUrl: "", sku: "QA-11", unitPrice: 100000, quantity: 1, totalPrice: 100000, isSelected: true }],
  totalQuantity: 1,
  subtotal: 100000
};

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
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

async function installAccount(context, user = account) {
  await context.addInitScript((user) => {
    localStorage.setItem("fashion-customer-access-token", "qa-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify(user));
  }, user);
}

function apiResponse(route, data = {}, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
}

test("customer profile can add, edit, set default, and delete account-scoped addresses", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await installAccount(context);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  let addresses = [{ ...firstAddress }, { ...secondAddress }];
  let nextId = 103;
  const ownerHeaders = [];

  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.endsWith("/security/csrf-token")) return apiResponse(route, { csrfToken: "qa-csrf" });
    if (path.endsWith("/users/profile/addresses")) {
      ownerHeaders.push(request.headers().authorization || "");
      if (request.method() === "GET") return apiResponse(route, { addresses });
      if (request.method() === "POST") {
        const address = { ...request.postDataJSON(), id: nextId++, isDefault: addresses.length === 0 || request.postDataJSON().isDefault };
        if (address.isDefault) addresses = addresses.map((item) => ({ ...item, isDefault: false }));
        addresses.push(address);
        return apiResponse(route, { address }, 201);
      }
    }
    const addressRoute = path.match(/\/users\/profile\/addresses\/(\d+)(?:\/default)?$/);
    if (addressRoute) {
      const id = Number(addressRoute[1]);
      if (request.method() === "PATCH") {
        addresses = addresses.map((item) => ({ ...item, isDefault: item.id === id }));
        return apiResponse(route, { address: addresses.find((item) => item.id === id) });
      }
      if (request.method() === "PUT") {
        const body = request.postDataJSON();
        const existing = addresses.find((item) => item.id === id);
        const address = { ...existing, ...body, id, isDefault: body.isDefault ?? existing.isDefault };
        if (address.isDefault) addresses = addresses.map((item) => ({ ...item, isDefault: false }));
        addresses = addresses.map((item) => item.id === id ? address : item);
        return apiResponse(route, { address });
      }
      if (request.method() === "DELETE") {
        const removed = addresses.find((item) => item.id === id);
        addresses = addresses.filter((item) => item.id !== id);
        let defaultAddress = null;
        if (removed?.isDefault && addresses.length) {
          addresses[0] = { ...addresses[0], isDefault: true };
          defaultAddress = addresses[0];
        }
        return apiResponse(route, { id, deleted: true, defaultAddress });
      }
    }
    if (path.endsWith("/users/profile")) return apiResponse(route, { user: account });
    if (path.endsWith("/social-connections")) return apiResponse(route, { connections: [] });
    if (path.endsWith("/payment-methods")) return apiResponse(route, { paymentMethods: [] });
    if (path.endsWith("/products")) return apiResponse(route, { products: [], pagination: { page: 1, totalPages: 0, total: 0 } });
    if (path.endsWith("/cart")) return apiResponse(route, { cart: { items: [], totalQuantity: 0, subtotal: 0 } });
    if (path.endsWith("/wishlist")) return apiResponse(route, { wishlist: [], total: 0 });
    if (path.endsWith("/notifications")) return apiResponse(route, { notifications: [], unreadCount: 0 });
    return apiResponse(route);
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/#profile`, { waitUntil: "domcontentloaded" });
    await page.locator("#profile-address [data-customer-address='101']").waitFor({ state: "visible" });
    assert.equal(await page.locator("#profile-address [data-address-default]").count(), 1);

    await page.locator("[data-address-default='102']").click();
    await page.locator("#profile-address [data-customer-address='102'] .customer-address-default").waitFor({ state: "visible" });
    assert.equal(addresses.filter((item) => item.isDefault).length, 1);
    assert.equal(addresses.find((item) => item.isDefault).id, 102);

    await page.locator("[data-address-edit='101']").click();
    const editForm = page.locator("[data-customer-address-form]");
    await editForm.locator("[name='detailAddress']").fill("14 Nguyen Hue");
    await editForm.locator("[name='label']").selectOption("office");
    await editForm.locator("[type='submit']").click();
    await page.locator("#profile-address [data-customer-address='101']").filter({ hasText: "14 Nguyen Hue" }).waitFor({ state: "visible" });

    await page.locator("[data-address-add]").click();
    const addForm = page.locator("[data-customer-address-form]");
    await addForm.locator("[name='recipientName']").fill("New QA recipient");
    await addForm.locator("[name='detailAddress']").fill("88 Tran Hung Dao");
    await addForm.locator("[name='provinceCode']").selectOption("79");
    await addForm.locator("[name='wardCode']").selectOption("26732");
    await addForm.locator("[type='submit']").click();
    await page.locator("#profile-address [data-customer-address='103']").filter({ hasText: "88 Tran Hung Dao" }).waitFor({ state: "visible" });
    assert.equal(addresses.find((item) => item.id === 103).isDefault, false);

    page.once("dialog", (dialog) => dialog.accept());
    await page.locator("[data-address-delete='103']").click();
    await page.locator("#profile-address [data-customer-address='103']").waitFor({ state: "detached" });
    assert.equal(addresses.some((item) => item.id === 103), false);
    assert.ok(ownerHeaders.length > 0 && ownerHeaders.every((header) => header === "Bearer qa-token"));
    assert.equal(addresses.filter((item) => item.isDefault).length, 1);
  } finally {
    await context.close();
  }
});

test("profile shows an address load error without claiming the address book is empty", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await installAccount(context);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  let addressReads = 0;

  await page.route(`${apiBase}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/security/csrf-token")) return apiResponse(route, { csrfToken: "qa-csrf" });
    if (path.endsWith("/users/profile/addresses")) {
      addressReads += 1;
      if (addressReads === 1) {
        return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ success: false, message: "Address route is not deployed." }) });
      }
      return apiResponse(route, { addresses: [] });
    }
    if (path.endsWith("/users/profile")) return apiResponse(route, { user: account });
    if (path.endsWith("/social-connections")) return apiResponse(route, { connections: [] });
    if (path.endsWith("/payment-methods")) return apiResponse(route, { paymentMethods: [] });
    if (path.endsWith("/cart")) return apiResponse(route, { cart: { items: [], totalQuantity: 0, subtotal: 0 } });
    if (path.endsWith("/wishlist")) return apiResponse(route, { wishlist: [], total: 0 });
    if (path.endsWith("/notifications")) return apiResponse(route, { notifications: [], unreadCount: 0 });
    return apiResponse(route);
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/#profile`, { waitUntil: "domcontentloaded" });
    await page.locator("#profile-address [data-profile-retry]").waitFor({ state: "visible" });
    assert.equal(await page.locator("#profile-address .customer-profile-muted").count(), 0);

    await page.locator("#profile-address [data-profile-retry]").click();
    await page.locator("#profile-address .customer-profile-muted").waitFor({ state: "visible" });
    assert.equal(await page.locator("#profile-address [data-profile-retry]").count(), 0);
  } finally {
    await context.close();
  }
});

test("checkout preselects the saved default and orders with a temporary address without changing the default", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await installAccount(context);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const addresses = [
    { ...firstAddress, provinceCode: "legacy-province", wardCode: "legacy-ward" },
    { ...secondAddress, provinceCode: "legacy-province", wardCode: "legacy-ward" }
  ];
  let checkoutBody = null;

  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.endsWith("/security/csrf-token")) return apiResponse(route, { csrfToken: "qa-csrf" });
    if (path.endsWith("/users/profile/addresses")) {
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        const address = { ...body, id: 103, isDefault: addresses.length === 0 || body.isDefault };
        if (address.isDefault) addresses.forEach((item) => { item.isDefault = false; });
        addresses.push(address);
        return apiResponse(route, { address }, 201);
      }
      return apiResponse(route, { addresses });
    }
    if (path.endsWith("/cart") && request.method() === "GET") return apiResponse(route, { cart });
    if (path.endsWith("/cart/checkout") && request.method() === "POST") {
      checkoutBody = request.postDataJSON();
      const order = { id: 501, orderCode: "ORD-QA-501", customerId: account.id, customerName: checkoutBody.customerName, customerEmail: checkoutBody.customerEmail, customerPhone: checkoutBody.customerPhone, shippingAddress: checkoutBody.shippingAddress, status: "pending", paymentStatus: "unpaid", paymentMethod: "cod", subtotal: 100000, discountTotal: 0, shippingFee: 0, taxTotal: 0, grandTotal: 100000, items: cart.items, history: [], transactions: [] };
      return apiResponse(route, { order, payment: null }, 201);
    }
    if (path.endsWith("/products")) return apiResponse(route, { products: [], pagination: { page: 1, totalPages: 0, total: 0 } });
    if (path.endsWith("/wishlist")) return apiResponse(route, { wishlist: [], total: 0 });
    if (path.endsWith("/notifications")) return apiResponse(route, { notifications: [], unreadCount: 0 });
    return apiResponse(route);
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    const savedCard = page.locator("[data-checkout-saved-address]");
    await savedCard.waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[data-checkout-address-fields]")?.hidden === true);
    assert.match(await savedCard.innerText(), /QA shopper/);
    assert.match(await savedCard.innerText(), /12 Nguyen Hue/);

    await page.locator("[data-checkout-address-change]").click();
    await page.locator("[data-checkout-select-address='102']").click();
    await page.locator("[data-checkout-saved-address]").getByText("QA recipient").waitFor({ state: "visible" });

    await page.locator("[data-checkout-address-add]").click();
    const checkoutAddressForm = page.locator("[data-customer-address-form]");
    await checkoutAddressForm.locator("[name='recipientName']").fill("Checkout recipient");
    await checkoutAddressForm.locator("[name='phone']").fill("0923456789");
    await checkoutAddressForm.locator("[name='detailAddress']").fill("88 Tran Hung Dao");
    await checkoutAddressForm.locator("[name='provinceCode']").selectOption("79");
    await checkoutAddressForm.locator("[name='wardCode']").selectOption("26732");
    await checkoutAddressForm.locator("[type='submit']").click();
    await page.locator("[data-checkout-saved-address]").getByText("Checkout recipient").waitFor({ state: "visible" });
    assert.equal(addresses.find((item) => item.id === 103).isDefault, false, "a checkout-only address does not change the saved default");

    await page.locator("input[name='paymentMethod'][value='cod']").check();
    await page.locator("[data-checkout-submit]").click();
    await page.locator('[data-order-success-modal][data-modal-state="success"]').waitFor({ state: "visible" });

    assert.equal(checkoutBody.shippingAddress.detail_address, "88 Tran Hung Dao");
    assert.equal(checkoutBody.shippingAddress.receiver_name, "Checkout recipient");
    assert.equal(addresses.find((item) => item.isDefault).id, firstAddress.id, "using another address for one order does not replace the saved default");
  } finally {
    await context.close();
  }
});

test("empty checkout address book shows add action and hydrates name and profile address", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const authUser = { id: account.id, name: "Auth shopper", email: account.email, phone: account.phone };
  await installAccount(context, authUser);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const saved = [];

  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/security/csrf-token")) return apiResponse(route, { csrfToken: "qa-csrf" });
    if (path.endsWith("/users/profile/addresses")) {
      if (request.method() === "POST") {
        const address = { ...request.postDataJSON(), id: 103, isDefault: saved.length === 0 || request.postDataJSON().isDefault };
        saved.push(address);
        return apiResponse(route, { address }, 201);
      }
      return apiResponse(route, { addresses: saved });
    }
    if (path.endsWith("/users/profile")) return apiResponse(route, {
      user: {
        id: account.id,
        fullName: "QA shopper",
        email: account.email,
        phone: account.phone,
        address: {
          line1: "12 Nguyen Hue",
          province: "Ho Chi Minh",
          ward: "Con Dao"
        }
      }
    });
    if (path.endsWith("/cart") && request.method() === "GET") return apiResponse(route, { cart });
    if (path.endsWith("/products")) return apiResponse(route, { products: [], pagination: { page: 1, totalPages: 0, total: 0 } });
    if (path.endsWith("/wishlist")) return apiResponse(route, { wishlist: [], total: 0 });
    if (path.endsWith("/notifications")) return apiResponse(route, { notifications: [], unreadCount: 0 });
    return apiResponse(route);
  });

  try {
    await page.goto(`${frontendServer.baseUrl}/customer/#checkout`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-checkout-empty-address]").waitFor({ state: "visible" });
    await page.locator("[data-checkout-address-add]").waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelector("[name='customerName']")?.value === "QA shopper"
      && document.querySelector("[name='line1']")?.value === "12 Nguyen Hue"
      && document.querySelector("[data-province-select]")?.value === "79"
      && document.querySelector("[data-ward-select]")?.value === "26732");

    await page.locator("[data-checkout-address-add]").click();
    const form = page.locator("[data-customer-address-form]");
    assert.equal(await form.locator("[name='recipientName']").inputValue(), "Auth shopper");
    await form.locator("[name='detailAddress']").fill("88 Tran Hung Dao");
    await form.locator("[name='provinceCode']").selectOption("79");
    await form.locator("[name='wardCode']").selectOption("26732");
    await form.locator("[type='submit']").click();

    await page.locator("[data-checkout-saved-address]").getByText("Auth shopper").waitFor({ state: "visible" });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].isDefault, true);
    assert.equal(saved[0].detailAddress, "88 Tran Hung Dao");
    assert.equal(await page.locator("[data-checkout-address-fields]").first().isHidden(), true);
  } finally {
    await context.close();
  }
});
