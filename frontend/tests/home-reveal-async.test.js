import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const apiBase = "https://nl-store.onrender.com/api/v1";
const widths = [320, 390, 768, 834, 1024, 1366, 1920];
const screenshotDir = path.resolve("reports/evidence/system-fix-2026-12-08");
const products = [{
  id: 9001,
  name: "Reveal regression product",
  sku: "QA-REVEAL-1",
  status: "active",
  price: 100000,
  stock: 9,
  sold: 1,
  thumbnailUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'/%3E",
  categoryName: "Phụ kiện"
}];
const categories = [
  { id: 9901, name: "Danh mục hồi quy", slug: "reveal-regression", productCount: 1 },
  { id: 9902, name: "Danh mục thứ hai", slug: "reveal-second", productCount: 2 }
];
const brands = [{ id: 9801, name: "Thương hiệu hồi quy", slug: "reveal-brand" }];
const cmsItems = [{ id: 9701, contentKey: "qa-reveal-story", type: "about", title: "QA story reveal heading", body: "Nội dung CMS được tải bất đồng bộ." }];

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

async function installApiMocks(page, { noIntersectionObserver = false } = {}) {
  if (noIntersectionObserver) {
    await page.addInitScript(() => {
      Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: undefined });
    });
  }
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route("https://fonts.gstatic.com/**", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route("https://cdnjs.cloudflare.com/**", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route(`${apiBase}/**`, async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const pathname = new URL(route.request().url()).pathname;
    let payload;
    let delay = 0;
    if (pathname.endsWith("/products")) {
      payload = { success: true, data: { products, pagination: { page: 1, totalPages: 1, totalItems: products.length } } };
    } else if (pathname.endsWith("/categories")) {
      delay = 120;
      payload = { success: true, data: { categories, pagination: { page: 1, totalPages: 1, totalItems: categories.length } } };
    } else if (pathname.endsWith("/brands")) {
      delay = 140;
      payload = { success: true, data: { brands } };
    } else if (pathname.endsWith("/cms")) {
      delay = 160;
      payload = { success: true, data: { items: cmsItems } };
    } else if (pathname.endsWith("/flash-sales")) {
      payload = { success: true, data: { campaigns: [] } };
    } else {
      payload = { success: true, data: {} };
    }
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
  });
}

async function openCustomerHome(context, viewport, options) {
  const page = await context.newPage();
  await page.setViewportSize({ width: viewport, height: 900 });
  await installApiMocks(page, options);
  await page.goto(`${server.baseUrl}/customer/#home`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-home-content][data-loaded='true']").waitFor({ state: "attached" });
  await page.getByRole("heading", { name: "QA story reveal heading" }).waitFor({ state: "attached" });
  await page.getByRole("heading", { name: "Danh mục hồi quy" }).waitFor({ state: "attached" });
  await page.getByRole("link", { name: /Thương hiệu hồi quy/ }).waitFor({ state: "attached" });
  await page.locator("[data-newsletter-popup-close]").click({ timeout: 3000 }).catch(() => {});
  return page;
}

async function assertRevealVisible(page, locator, label) {
  await locator.scrollIntoViewIfNeeded();
  const handle = await locator.elementHandle();
  assert.ok(handle, `${label} should remain mounted after its asynchronous update`);
  await page.waitForFunction((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return style.opacity === "1" && rect.width > 0 && rect.height > 0 && !element.hidden;
  }, handle, { timeout: 4000 });
}

async function revealAllSections(page) {
  const revealItems = page.locator("[data-reveal]");
  const count = await revealItems.count();
  assert.ok(count > 0, "homepage should render revealable sections");
  for (let index = 0; index < count; index += 1) {
    const item = revealItems.nth(index);
    if (await item.evaluate((element) => element.hidden || getComputedStyle(element).display === "none")) continue;
    await assertRevealVisible(page, item, `data-reveal item ${index + 1}`);
  }
}

test("asynchronously replaced category, brand, and CMS reveal content is visible at required viewport widths", async () => {
  await mkdir(screenshotDir, { recursive: true });
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await openCustomerHome(context, width, {});
    try {
      await assertRevealVisible(page, page.locator("[data-category-showcase-section]"), "category showcase");
      await assertRevealVisible(page, page.locator("[data-category-showcase-section] .category-showcase-card").first(), "category card");
      await assertRevealVisible(page, page.locator("[data-brand-showcase-section]"), "brand showcase");
      await assertRevealVisible(page, page.locator("#story"), "CMS story section");
      await revealAllSections(page);

      const visibleContent = await page.evaluate(() => ({
        category: getComputedStyle(document.querySelector("[data-category-showcase-section]")).opacity,
        categoryCards: [...document.querySelectorAll("[data-category-showcase-section] .category-showcase-card")]
          .filter((element) => !element.hidden)
          .every((element) => getComputedStyle(element).opacity === "1"),
        brand: getComputedStyle(document.querySelector("[data-brand-showcase-section]")).opacity,
        cms: getComputedStyle(document.querySelector("#story")).opacity,
        horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      }));
      assert.deepEqual(visibleContent, { category: "1", categoryCards: true, brand: "1", cms: "1", horizontalOverflow: false }, `viewport ${width}px`);

      if ([390, 1366].includes(width)) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: path.join(screenshotDir, `after-customer-${width}.png`), fullPage: true, animations: "disabled" });
      }
    } finally {
      await context.close();
    }
  }
});

test("new reveal content stays visible when IntersectionObserver is unavailable", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await openCustomerHome(context, 390, { noIntersectionObserver: true });
  try {
    for (const locator of [
      page.locator("[data-category-showcase-section]"),
      page.locator("[data-category-showcase-section] .category-showcase-card").first(),
      page.locator("[data-brand-showcase-section]"),
      page.locator("#story")
    ]) {
      const state = await locator.evaluate((element) => ({
        opacity: getComputedStyle(element).opacity,
        pending: element.classList.contains("reveal-pending"),
        visible: element.classList.contains("is-visible")
      }));
      assert.deepEqual(state, { opacity: "1", pending: false, visible: true });
    }
  } finally {
    await context.close();
  }
});

test("new reveal content stays visible with reduced motion enabled", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  const page = await openCustomerHome(context, 390, {});
  try {
    const states = await page.locator("[data-reveal]").evaluateAll((elements) => elements.map((element) => ({
      opacity: getComputedStyle(element).opacity,
      transform: getComputedStyle(element).transform,
      visible: element.classList.contains("is-visible")
    })));
    assert.ok(states.length > 0);
    assert.ok(states.every((state) => state.opacity === "1" && state.transform === "none" && state.visible));
  } finally {
    await context.close();
  }
});
