import test from "node:test";
import assert from "node:assert/strict";
process.env.CSRF_ENABLED = "true";
const { securityConfig } = await import("../config/security.config.js");
const { csrfProtection, issueCsrfToken } = await import("../middleware/csrf.middleware.js");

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
  assert.equal(response.cookies[0][2].httpOnly, true);
});

test("an invalid signed-cookie value is replaced with a fresh CSRF token", () => {
  const response = createResponseStub();
  const issued = issueCsrfToken({ signedCookies: { [securityConfig.csrf.cookieName]: "invalid" } }, response);

  assert.match(issued, /^[a-f0-9]{64}$/i);
  assert.notEqual(issued, "invalid");
  assert.equal(response.cookies.length, 1);
});

test("unsafe requests require matching signed cookie and CSRF header", () => {
  const token = "b".repeat(64);
  let rejected;
  csrfProtection({ method: "POST", signedCookies: {}, headers: {} }, {}, (error) => { rejected = error; });
  assert.equal(rejected?.code, "CSRF_TOKEN_INVALID");

  rejected = null;
  csrfProtection({
    method: "POST",
    signedCookies: { [securityConfig.csrf.cookieName]: token },
    headers: { [securityConfig.csrf.headerName]: "c".repeat(64) }
  }, {}, (error) => { rejected = error; });
  assert.equal(rejected?.code, "CSRF_TOKEN_INVALID");

  let passed = false;
  csrfProtection({
    method: "PATCH",
    signedCookies: { [securityConfig.csrf.cookieName]: token },
    headers: { [securityConfig.csrf.headerName]: token }
  }, {}, (error) => { assert.ifError(error); passed = true; });
  assert.equal(passed, true);
});

test("a remembered header cannot be reused after the signed CSRF cookie expires", () => {
  const expiredHeader = "d".repeat(64);
  let rejected;
  csrfProtection({
    method: "POST",
    signedCookies: {},
    headers: { [securityConfig.csrf.headerName]: expiredHeader }
  }, {}, (error) => { rejected = error; });

  assert.equal(rejected?.statusCode, 403);
  assert.equal(rejected?.code, "CSRF_TOKEN_INVALID");
});
