import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolvePagesApiConfig, replacePagesApiConfig } from "../scripts/configure-pages-api.mjs";

const productionApi = "https://nl-store.onrender.com/api/v1";
const qaApi = "https://nl-store-qa.onrender.com/api/v1";

test("Pages production branch can only target the configured production API", () => {
  assert.deepEqual(resolvePagesApiConfig({ apiBaseUrl: productionApi, branch: "main" }), {
    apiBaseUrl: productionApi,
    apiOrigin: "https://nl-store.onrender.com"
  });
  assert.throws(() => resolvePagesApiConfig({ apiBaseUrl: qaApi, branch: "main" }), /production Pages branch/);
});

test("Pages preview branches reject the production API and accept a separate HTTPS QA API", () => {
  assert.deepEqual(resolvePagesApiConfig({ apiBaseUrl: qaApi, branch: "qa" }), {
    apiBaseUrl: qaApi,
    apiOrigin: "https://nl-store-qa.onrender.com"
  });
  assert.throws(() => resolvePagesApiConfig({ apiBaseUrl: productionApi, branch: "qa" }), /cannot target the production API/);
});

test("Pages API configuration rejects insecure, credential-bearing, and non-API URLs", () => {
  for (const apiBaseUrl of [
    "http://localhost:5000/api/v1",
    "https://user:pass@example.test/api/v1",
    "https://api.example.test/api/v1?token=x",
    "https://api.example.test/"
  ]) {
    assert.throws(() => resolvePagesApiConfig({ apiBaseUrl, branch: "qa" }));
  }
  assert.throws(() => resolvePagesApiConfig({ apiBaseUrl: qaApi, branch: "", productionBranch: "main" }));
});

test("Pages config replacement changes only the two API endpoint declarations", async () => {
  const source = await readFile(new URL("../assets/js/app-config.js", import.meta.url), "utf8");
  const configured = replacePagesApiConfig(source, { apiBaseUrl: qaApi, apiOrigin: "https://nl-store-qa.onrender.com" });
  assert.match(configured, /window\.FASHION_API_BASE_URL = "https:\/\/nl-store-qa\.onrender\.com\/api\/v1";/);
  assert.match(configured, /window\.FASHION_API_ORIGIN = "https:\/\/nl-store-qa\.onrender\.com";/);
  assert.match(configured, /window\.normalizeImageUrl = function/);
  assert.throws(() => replacePagesApiConfig("window.FASHION_API_BASE_URL = 'x';", { apiBaseUrl: qaApi, apiOrigin: "https://nl-store-qa.onrender.com" }));
});
