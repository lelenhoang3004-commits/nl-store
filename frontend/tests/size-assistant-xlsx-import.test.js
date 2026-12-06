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
  "xl/worksheets/sheet1.xml": "<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>size</t></is></c><c r=\"B1\" t=\"inlineStr\"><is><t>body_chest</t></is></c></row><row r=\"2\"><c r=\"A2\" t=\"inlineStr\"><is><t>M</t></is></c><c r=\"B2\" t=\"inlineStr\"><is><t>88-96</t></is></c></row></sheetData></worksheet>"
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
      : pathname.endsWith("/admin/products") ? { products: [] }
        : pathname.endsWith("/admin/categories") ? { categories: [] } : {};
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  try {
    await page.goto(`${server.baseUrl}/admin/#size-charts`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-size-new]").waitFor({ state: "visible" });
    await page.locator("[data-size-new]").click();
    await page.locator("[data-size-import]").setInputFiles({
      name: "size-chart.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: workbook
    });
    await page.waitForFunction(
      () => document.querySelector("[data-size-form-status]")?.textContent.includes("Đã đọc 1 dòng"),
      null,
      { timeout: 5_000 }
    );
    assert.equal(await page.locator("[data-size-table-body] tr").count(), 1);
    assert.deepEqual(pageErrors, []);
  } finally {
    await context.close();
  }
});
