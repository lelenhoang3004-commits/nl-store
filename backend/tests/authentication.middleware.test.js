import assert from "node:assert/strict";
import test from "node:test";
import { createAuthenticationMiddleware } from "../middleware/authentication.middleware.js";
import { signAccessToken } from "../utils/jwt.util.js";

function callMiddleware(middleware, token) {
  const request = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  return new Promise((resolve) => {
    Promise.resolve(middleware(request, {}, (error) => resolve({ error: error || null, user: request.user || null })))
      .catch((error) => resolve({ error, user: request.user || null }));
  });
}

function accessToken(id, authVersion) {
  return signAccessToken({
    sub: String(id), role: "CUSTOMER", permissions: [], sessionAudience: "customer",
    ...(authVersion === undefined ? {} : { authVersion })
  });
}

test("password-version changes revoke only the affected account access tokens", async () => {
  const versions = new Map([[42, 0], [43, 0]]);
  const lookups = [];
  const middleware = createAuthenticationMiddleware({
    async getAuthVersion(id) { lookups.push(String(id)); return versions.has(Number(id)) ? versions.get(Number(id)) : null; }
  });
  const oldCustomerToken = accessToken(42, 0);
  const otherCustomerToken = accessToken(43, 0);

  const beforeReset = await callMiddleware(middleware, oldCustomerToken);
  assert.equal(beforeReset.error, null);
  assert.equal(beforeReset.user.id, "42");

  versions.set(42, 1);
  const afterReset = await callMiddleware(middleware, oldCustomerToken);
  assert.equal(afterReset.error?.code, "ACCESS_TOKEN_REVOKED");

  const otherAccount = await callMiddleware(middleware, otherCustomerToken);
  assert.equal(otherAccount.error, null);
  assert.equal(otherAccount.user.id, "43");
  const newToken = await callMiddleware(middleware, accessToken(42, 1));
  assert.equal(newToken.error, null);
  assert.deepEqual(lookups, ["42", "42", "43", "42"]);
});

test("legacy access tokens remain valid at version zero and are revoked after a password change", async () => {
  let currentVersion = 0;
  const middleware = createAuthenticationMiddleware({ async getAuthVersion() { return currentVersion; } });
  const legacyToken = accessToken(51);

  assert.equal((await callMiddleware(middleware, legacyToken)).error, null);
  currentVersion = 1;
  assert.equal((await callMiddleware(middleware, legacyToken)).error?.code, "ACCESS_TOKEN_REVOKED");
});

test("missing tokens and missing accounts are rejected without assigning a principal", async () => {
  let lookups = 0;
  const middleware = createAuthenticationMiddleware({ async getAuthVersion() { lookups += 1; return null; } });

  const missingToken = await callMiddleware(middleware, null);
  assert.equal(missingToken.error?.code, "ACCESS_TOKEN_REQUIRED");
  assert.equal(lookups, 0);

  const missingAccount = await callMiddleware(middleware, accessToken(404, 0));
  assert.equal(missingAccount.error?.code, "ACCESS_TOKEN_REVOKED");
  assert.equal(missingAccount.user, null);
  assert.equal(lookups, 1);
});

test("database lookup failures propagate instead of being mislabeled as revoked tokens", async () => {
  const databaseError = new Error("database unavailable");
  const middleware = createAuthenticationMiddleware({ async getAuthVersion() { throw databaseError; } });

  const result = await callMiddleware(middleware, accessToken(42, 0));
  assert.equal(result.error, databaseError);
  assert.equal(result.error?.code, undefined);
});
