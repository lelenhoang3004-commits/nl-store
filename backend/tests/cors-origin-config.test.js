import test from "node:test";
import assert from "node:assert/strict";
import { normalizeClientOrigin, resolveClientOrigins } from "../config/app.config.js";
import { securityConfig } from "../config/security.config.js";

test("CORS config reduces a configured frontend URL to its browser origin", () => {
  assert.equal(normalizeClientOrigin("  https://nl-store.pages.dev/customer/  "), "https://nl-store.pages.dev");
  assert.equal(normalizeClientOrigin("https://admin.example.com/"), "https://admin.example.com");
});

test("CORS config rejects malformed and non-web origins", () => {
  assert.equal(normalizeClientOrigin("not a URL"), null);
  assert.equal(normalizeClientOrigin("file:///tmp/site"), null);
  assert.equal(normalizeClientOrigin("https://user:pass@example.com"), null);
});

test("production CORS always allows the configured storefront origin and the deployed Pages origin", () => {
  assert.deepEqual(
    resolveClientOrigins({
      NODE_ENV: "production",
      CLIENT_ORIGINS: " http://localhost:5500, https://admin.example.com/path/ , https://admin.example.com/ ",
      PUBLIC_FRONTEND_ORIGIN: "https://shop.example.com/customer/"
    }),
    ["https://admin.example.com", "https://shop.example.com", "https://nl-store.pages.dev"]
  );
});

test("production CORS does not permit arbitrary Pages preview origins", () => {
  const origins = resolveClientOrigins({ NODE_ENV: "production" });
  assert.deepEqual(origins, ["https://nl-store.pages.dev"]);
  assert.equal(origins.includes("https://random-project.pages.dev"), false);
});

test("CORS permits the idempotency header required by browser checkout requests", () => {
  assert.ok(securityConfig.cors.allowedHeaders.includes("Idempotency-Key"));
});
