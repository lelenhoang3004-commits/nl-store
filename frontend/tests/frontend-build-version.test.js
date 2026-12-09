import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import { createFrontendBuildInfo, renderFrontendBuildInfo, validatePagesProxyConfig } from "../../scripts/build-pages-version.js";
import { startFrontendTestServer } from "./helpers/frontend-test-server.js";

const commitSha = "a123456789012345678901234567890123456789";

test("Pages route manifest invokes the API proxy and leaves static assets out of Functions", () => {
  assert.equal(validatePagesProxyConfig(), true);
});

test("production Pages storefront uses same-origin API and keeps upload assets on Render", () => {
  const source = readFileSync(new URL("../assets/js/app-config.js", import.meta.url), "utf8");
  const location = { hostname: "nl-store.pages.dev", origin: "https://nl-store.pages.dev" };
  const sandbox = { location, window: { location, addEventListener() {} } };
  vm.runInNewContext(source, sandbox);

  assert.equal(sandbox.window.FASHION_API_BASE_URL, "https://nl-store.pages.dev/api/v1");
  assert.equal(sandbox.window.FASHION_API_ORIGIN, "https://nl-store.onrender.com");
});

test("non-production Pages preview origins keep the existing backend endpoint", () => {
  const source = readFileSync(new URL("../assets/js/app-config.js", import.meta.url), "utf8");
  const location = { hostname: "preview.nl-store.pages.dev", origin: "https://preview.nl-store.pages.dev" };
  const sandbox = { location, window: { location, addEventListener() {} } };
  vm.runInNewContext(source, sandbox);

  assert.equal(sandbox.window.FASHION_API_BASE_URL, "https://nl-store.onrender.com/api/v1");
});

test("Cloudflare Pages build identity records the exact commit, branch, and deployment URL", () => {
  const info = createFrontendBuildInfo({
    CF_PAGES: "1",
    CF_PAGES_COMMIT_SHA: commitSha,
    CF_PAGES_BRANCH: "main",
    CF_PAGES_URL: "https://preview.nl-store.pages.dev"
  });

  assert.deepEqual(info, {
    commitSha,
    branch: "main",
    deploymentUrl: "https://preview.nl-store.pages.dev"
  });
  assert.match(renderFrontendBuildInfo(info), new RegExp(commitSha));
  assert.match(renderFrontendBuildInfo(info), /"branch":"main"/);
});

test("Pages build refuses to publish when Cloudflare omits its deployment SHA", () => {
  assert.throws(
    () => createFrontendBuildInfo({ CF_PAGES: "1", CF_PAGES_BRANCH: "main" }),
    /did not provide CF_PAGES_COMMIT_SHA/
  );
});

test("local frontend builds can identify their checked-out source commit", () => {
  const info = createFrontendBuildInfo({ CF_PAGES: "0" });
  assert.match(info.commitSha, /^[a-f0-9]{40}$/);
  assert.ok(info.branch.length > 0);
});

test("the local Pages build marker URL serves JavaScript rather than an HTML fallback", async () => {
  const server = await startFrontendTestServer();
  try {
    const response = await fetch(`${server.baseUrl}/frontend-build.js`);
    const contentType = response.headers.get("content-type") || "";
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(contentType, /(?:application|text)\/(?:javascript|ecmascript)/i);
    assert.match(body, /NL_STORE_BUILD_INFO/);
    assert.doesNotMatch(body, /<!doctype html/i);
  } finally {
    await server.close();
  }
});
