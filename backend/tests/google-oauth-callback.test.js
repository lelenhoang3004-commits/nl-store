import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleOAuthCallbackUrl } from "../config/google-oauth-callback.js";

const pagesCallback = "https://nl-store.pages.dev/api/v1/auth/google/callback";

test("Google OAuth production callback defaults to the same-origin Pages endpoint", () => {
  assert.equal(resolveGoogleOAuthCallbackUrl("", {
    isProduction: true,
    frontendOrigin: "https://nl-store.pages.dev/customer/"
  }), pagesCallback);
});

test("Google OAuth production callback keeps the configured canonical Pages endpoint", () => {
  assert.equal(resolveGoogleOAuthCallbackUrl(pagesCallback, {
    isProduction: true,
    frontendOrigin: "https://nl-store.pages.dev"
  }), pagesCallback);
});

test("Google OAuth production callback rejects a different origin or endpoint", () => {
  for (const invalid of [
    "https://nl-store.onrender.com/api/v1/auth/google/callback",
    "https://nl-store.pages.dev/api/v1/auth/facebook/callback",
    "https://nl-store.pages.dev/api/v1/auth/google/callback?next=attacker.example",
    "http://nl-store.pages.dev/api/v1/auth/google/callback",
    "not a URL"
  ]) {
    assert.equal(resolveGoogleOAuthCallbackUrl(invalid, {
      isProduction: true,
      frontendOrigin: "https://nl-store.pages.dev"
    }), pagesCallback);
  }
});

test("non-production Google OAuth preserves an explicit callback and local fallback", () => {
  assert.equal(resolveGoogleOAuthCallbackUrl("http://localhost:5000/custom-callback", {
    isProduction: false
  }), "http://localhost:5000/custom-callback");
  assert.equal(resolveGoogleOAuthCallbackUrl("", {
    isProduction: false,
    localFallbackOrigin: "http://127.0.0.1:5000"
  }), "http://127.0.0.1:5000/api/v1/auth/google/callback");
});
