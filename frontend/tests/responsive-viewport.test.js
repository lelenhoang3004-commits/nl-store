import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let baseUrl = process.env.RESPONSIVE_BASE_URL?.replace(/\/$/, "") || "";
const screenshotDir = process.env.RESPONSIVE_SCREENSHOT_DIR || "";
const widths = [160, 180, 192, 200, 240, 280, 320, 360, 375, 390, 393, 412, 414, 430, 480, 600, 768, 800, 820, 834, 1024, 1194, 1280, 1366, 1440, 1536, 1600, 1920, 2560, 3440, 3840];
const screenshotWidths = [200, 320, 390, 430, 768, 834, 1024, 1366, 1440, 1920, 2560, 3440, 3840];
const routes = [
  ["customer home", "/customer/"],
  ["customer products", "/customer/#products"],
  ["customer product detail", "/customer/#product-detail/1"],
  ["customer cart", "/customer/#cart"],
  ["customer checkout", "/customer/#checkout"],
  ["customer order history", "/customer/#orders"],
  ["customer profile", "/customer/#profile"],
  ["customer login", "/customer/#login"],
  ["customer registration", "/customer/#register"],
  ["customer forgot password", "/customer/#forgot-password"],
  ["admin login", "/admin/#login"],
  ["admin forgot password", "/admin/#forgot-password"],
  ["admin dashboard route", "/admin/#dashboard"],
  ["admin product route", "/admin/#products"],
  ["admin order route", "/admin/#orders"]
];

let browser;
let frontendServer;
before(async () => {
  if (!baseUrl) {
    frontendServer = await startFrontendTestServer();
    baseUrl = frontendServer.baseUrl;
  }
  const chromeCandidates = [
    process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ].filter(Boolean);
  const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});
after(async () => {
  try { await browser?.close(); } finally { await frontendServer?.close(); }
});

for (const [name, route] of routes) {
  test(`${name} has no page-level horizontal overflow at supported widths`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    try {
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(250);

      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        const dimensions = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          pageWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
        }));
        assert.ok(
          dimensions.pageWidth <= dimensions.clientWidth + 1,
          `${name} at ${width}px scrolls horizontally (${dimensions.pageWidth}px > ${dimensions.clientWidth}px)`
        );

        if (screenshotDir && screenshotWidths.includes(width) && ["customer home", "customer login", "admin login"].includes(name)) {
          await mkdir(screenshotDir, { recursive: true });
          await page.screenshot({ path: path.join(screenshotDir, `${name.replaceAll(" ", "-")}-${width}.jpg`), type: "jpeg", quality: 76, animations: "disabled" });
        }
      }

      assert.deepEqual(pageErrors, [], `${name} should not raise uncaught browser errors`);
    } finally {
      await page.close();
    }
  });
}

test("customer layout reflows after portrait-to-landscape resize", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(`${baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      assert.ok(dimensions.scroll <= dimensions.client + 1, `layout overflows at ${viewport.width}x${viewport.height}`);
    }
  } finally {
    await page.close();
  }
});
