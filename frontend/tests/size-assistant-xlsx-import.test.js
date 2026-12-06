import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

let server;
let browser;

function makeXlsx(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const raw = Buffer.from(text);
    const compressed = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localParts.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, nameBytes);
    localOffset += local.length + nameBytes.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

import { deflateRawSync } from "node:zlib";

const workbook = makeXlsx({
  "xl/workbook.xml": "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Sizes\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
  "xl/_rels/workbook.xml.rels": "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Target=\"worksheets/sheet1.xml\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\"/></Relationships>",
  "xl/worksheets/sheet1.xml": "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>size</t></is></c><c r=\"B1\" t=\"inlineStr\"><is><t>variant_size</t></is></c><c r=\"C1\" t=\"inlineStr\"><is><t>body_wristCircumference</t></is></c><c r=\"D1\" t=\"inlineStr\"><is><t>garment_caseDiameter</t></is></c><c r=\"E1\" t=\"inlineStr\"><is><t>unit_body_wristCircumference</t></is></c><c r=\"F1\" t=\"inlineStr\"><is><t>unit_garment_caseDiameter</t></is></c></row><row r=\"2\"><c r=\"A2\" t=\"inlineStr\"><is><t>40 mm</t></is></c><c r=\"B2\" t=\"inlineStr\"><is><t>40mm</t></is></c><c r=\"C2\" t=\"inlineStr\"><is><t>15-17</t></is></c><c r=\"D2\" t=\"inlineStr\"><is><t>40</t></is></c><c r=\"E2\" t=\"inlineStr\"><is><t>cm</t></is></c><c r=\"F2\" t=\"inlineStr\"><is><t>mm</t></is></c></row></sheetData></worksheet>"
});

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

test("Admin imports a compressed XLSX size chart into editable rows", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem("fashion_admin_access_token", "size-chart-test-token");
    localStorage.setItem("fashion_admin_user", JSON.stringify({ id: 1, name: "Test Admin", email: "admin@example.test", role: "ADMIN" }));
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/api/v1/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const data = pathname.endsWith("/admin/products/size-charts")
      ? { items: [], total: 0, stats: { totalCharts: 0, activeCharts: 0, productsWithoutChart: 0 } }
      : pathname.endsWith("/admin/products/11/variants") ? { variants: [{ id: 5, size: "40mm", color: "Black", stock: 4 }] }
      : pathname.endsWith("/admin/products") ? { products: [] }
        : pathname.endsWith("/admin/categories") ? { categories: [] } : {};
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${server.baseUrl}/admin/#size-charts`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-size-new]").waitFor({ state: "visible" });
    await page.locator("[data-size-new]").click();
    await page.locator("[name=scopeValue]").fill("11");
    await page.locator("[data-size-import]").setInputFiles({
      name: "size-chart.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: workbook
    });
    await page.locator("[data-size-import-preview]").waitFor({ state: "visible", timeout: 5_000 });
    assert.equal(await page.locator("[data-size-import-preview] tbody tr").count(), 1);
    assert.equal(await page.locator("[data-import-apply]").isDisabled(), false);
    await page.locator("[data-import-apply]").click();
    assert.equal(await page.locator("[data-size-table-body] tr").count(), 1);
    assert.equal(await page.locator('[data-size-table-body] [data-size-range="wristCircumference"]').inputValue(), "15-17");
    assert.equal(await page.locator('[data-size-table-body] [data-size-garment="caseDiameter"]').inputValue(), "40");
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});

test("Customer can edit and retain a chart-specific body measurement with its configured unit", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem("fashion-customer-access-token", "size-profile-test-token");
    localStorage.setItem("fashion-customer-user", JSON.stringify({ id: 9, name: "Test Customer", role: "CUSTOMER" }));
  });
  const page = await context.newPage();
  let savedMeasurements;
  const chart = {
    id: 3, scopeType: "product", scopeValue: "33", gender: "male", title: "Áo thun · số đo riêng",
    measurementType: "body", unit: "cm", fields: [{ key: "custom_arm_circumference", label: "Vòng bắp tay", group: "body", unit: "cm" }],
    rows: [{ size: "M", body: { custom_arm_circumference: { min: 26, max: 30 } } }]
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    let data = {};
    if (pathname.endsWith("/security/csrf-token")) data = { csrfToken: "test-csrf-token" };
    else if (pathname.endsWith("/size-assistant/profiles") && request.method() === "GET") data = { profiles: [{
      id: 7, profileName: "Của tôi", gender: "male", fitPreference: "regular", measurements: { custom_arm_circumference: { value: 28, unit: "cm" } }
    }] };
    else if (pathname.endsWith("/size-assistant/profiles/7") && request.method() === "PUT") {
      savedMeasurements = request.postDataJSON().measurements;
      data = { profile: { id: 7, profileName: "Của tôi", gender: "male", fitPreference: "regular", measurements: savedMeasurements } };
    } else if (pathname.includes("/size-assistant/products/33/chart")) data = { chart, hasChart: true };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${server.baseUrl}/customer/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      const { openSizeAssistant } = await import("/customer/size-assistant/size-assistant-modal.js");
      await openSizeAssistant({ product: { id: 33, name: "Áo thun kiểm tra" } });
    });
    await page.locator("[data-profile-edit]").waitFor({ state: "visible", timeout: 5_000 }).catch(async () => {
      throw new Error(`Size modal did not render: ${await page.locator("body").innerText()}`);
    });
    await page.locator("[data-profile-edit]").click();
    await page.locator('[name="custom_arm_circumference"]').waitFor({ state: "visible" });
    assert.equal(await page.locator('[name="custom_arm_circumference"]').inputValue(), "28");
    await page.locator('[data-profile-form] [type="submit"]').click();
    await page.waitForFunction(() => document.querySelector("[data-profile-form-status]")?.textContent.length > 0);
    assert.deepEqual(savedMeasurements.custom_arm_circumference, { value: "28", unit: "cm" });
  } finally {
    await context.close();
  }
});
