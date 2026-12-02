import test from "node:test";
import assert from "node:assert/strict";
import { securityConfig } from "../config/security.config.js";
import { issueCsrfToken } from "../middleware/csrf.middleware.js";

function createResponseStub() {
  const cookies = [];
  return {
    cookies,
    cookie(...args) { cookies.push(args); }
  };
}

test("CSRF token issuance reuses the signed browser token instead of rotating it", () => {
  const token = "a".repeat(64);
  const response = createResponseStub();
  const issued = issueCsrfToken({ signedCookies: { [securityConfig.csrf.cookieName]: token } }, response);

  assert.equal(issued, token);
  assert.equal(response.cookies.length, 0, "a token already in the browser cookie must not be rotated");
});

test("CSRF token issuance creates a signed cookie when the browser has no valid token", () => {
  const response = createResponseStub();
  const issued = issueCsrfToken({ signedCookies: {} }, response);

  assert.match(issued, /^[a-f0-9]{64}$/i);
  assert.equal(response.cookies.length, 1);
  assert.equal(response.cookies[0][0], securityConfig.csrf.cookieName);
  assert.equal(response.cookies[0][1], issued);
  assert.equal(response.cookies[0][2].signed, true);
  assert.equal(response.cookies[0][2].httpOnly, false);
});

test("an invalid signed-cookie value is replaced with a fresh CSRF token", () => {
  const response = createResponseStub();
  const issued = issueCsrfToken({ signedCookies: { [securityConfig.csrf.cookieName]: "invalid" } }, response);

  assert.match(issued, /^[a-f0-9]{64}$/i);
  assert.notEqual(issued, "invalid");
  assert.equal(response.cookies.length, 1);
});
