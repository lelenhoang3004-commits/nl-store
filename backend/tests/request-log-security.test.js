import test from "node:test";
import assert from "node:assert/strict";
import { notFoundHandler } from "../middleware/not-found.middleware.js";
import { redactLogSecrets, safeRequestPath } from "../utils/request-log.util.js";

test("request logs use the pathname and omit OAuth callback query values", () => {
  const request = {
    path: "/api/v1/auth/google/callback",
    originalUrl: "/api/v1/auth/google/callback?code=oauth-code-value&state=oauth-state-value"
  };

  const path = safeRequestPath(request);

  assert.equal(path, "/api/v1/auth/google/callback");
  assert.doesNotMatch(path, /oauth-code-value|oauth-state-value|\?/);
});

test("fallback request paths and error messages redact query and bearer tokens", () => {
  const request = { originalUrl: "/api/v1/auth/google/callback?code=oauth-code-value&state=oauth-state-value" };
  const path = safeRequestPath(request);
  const errorText = redactLogSecrets("OAuth failed at ?code=oauth-code-value&state=oauth-state-value with Bearer abc.def.ghi");

  assert.equal(path, "/api/v1/auth/google/callback");
  assert.doesNotMatch(errorText, /oauth-code-value|oauth-state-value|abc\.def\.ghi/);
  assert.match(errorText, /\[REDACTED\]/);
});

test("unknown routes do not put callback query credentials into error messages", () => {
  let capturedError;
  notFoundHandler({
    method: "GET",
    path: "/api/v1/auth/google/callback",
    originalUrl: "/api/v1/auth/google/callback?code=oauth-code-value&state=oauth-state-value"
  }, {}, (error) => { capturedError = error; });

  assert.match(capturedError.message, /GET \/api\/v1\/auth\/google\/callback/);
  assert.doesNotMatch(capturedError.message, /oauth-code-value|oauth-state-value|\?/);
});
