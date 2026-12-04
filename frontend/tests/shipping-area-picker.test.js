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

test("shipper area picker supports whole-province and individual-ward coverage", async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route("**/__shipping-area-picker-test__", (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><html lang='vi'><head><meta charset='utf-8'></head><body></body></html>"
  }));
  await page.goto(`${frontendServer.baseUrl}/__shipping-area-picker-test__`);

  try {
    await page.evaluate(async () => {
      const [{ bindServiceAreaPicker }, { VIETNAM_ADMINISTRATIVE_2025 }] = await Promise.all([
        import("/admin/shipping/shipping.js?v=20261204-area-catalog-v1"),
        import("/assets/data/vietnam-administrative-2025.js")
      ]);
      const province = VIETNAM_ADMINISTRATIVE_2025[0];
      const host = document.createElement("div");
      const legacyArea = document.createElement("input");
      document.body.append(host, legacyArea);
      window.__areaPickerProvince = province;
      window.__readServiceAreas = bindServiceAreaPicker(host, VIETNAM_ADMINISTRATIVE_2025, [], "", legacyArea);
    });

    const province = await page.evaluate(() => window.__areaPickerProvince);
    await page.locator("[data-area-province]").selectOption(String(province.code));
    await page.locator("[data-area-toggle-province]").click();
    let selected = await page.evaluate(() => window.__readServiceAreas());
    assert.deepEqual(selected.map((area) => [area.regionLevel, area.regionCode]), [["province", String(province.code)]]);

    await page.locator(`[data-area-remove="province:${province.code}"]`).click();
    const ward = province.wards[0];
    await page.locator("[data-area-search]").fill(ward.name);
    await page.locator(`[data-area-ward="${ward.code}"]`).check();
    selected = await page.evaluate(() => window.__readServiceAreas());
    assert.deepEqual(selected.map((area) => [area.regionLevel, area.regionCode, area.provinceCode]), [["ward", String(ward.code), String(province.code)]]);
  } finally {
    await page.close();
  }
});
