import test from "node:test";
import assert from "node:assert/strict";
import { clearCsrfToken, getCsrfToken } from "../assets/js/csrf-token.js";

test("CSRF bootstrap sends credentials and reuses the token for the same API origin", async () => {
  const baseUrl = "https://api.example.test/api/v1";
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, async json() { return { data: { csrfToken: "test-csrf-token" } }; } };
  };
  clearCsrfToken(baseUrl);

  assert.equal(await getCsrfToken(baseUrl, fetchImpl, null), "test-csrf-token");
  assert.equal(await getCsrfToken("https://api.example.test/api/v2", fetchImpl, null), "test-csrf-token");
  assert.equal(requests.length, 1, "token is cached by API origin, not API path");
  assert.equal(requests[0].url, `${baseUrl}/security/csrf-token`);
  assert.equal(requests[0].options.method, "GET");
  assert.equal(requests[0].options.credentials, "include");

  clearCsrfToken(baseUrl);
});

test("CSRF bootstrap serializes concurrent tabs through the Web Locks API", async () => {
  const baseUrl = "https://locked-api.example.test/api/v1";
  const requests = [];
  const lockRequests = [];
  const lockManager = {
    async request(name, options, callback) {
      lockRequests.push({ name, options });
      const previous = this.pending || Promise.resolve();
      const next = previous.then(callback);
      this.pending = next.catch(() => {});
      return next;
    }
  };
  const fetchImpl = async (url) => {
    requests.push(url);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { ok: true, async json() { return { data: { csrfToken: "locked-csrf-token" } }; } };
  };
  clearCsrfToken(baseUrl);

  const tokens = await Promise.all([
    getCsrfToken(baseUrl, fetchImpl, lockManager),
    getCsrfToken(baseUrl, fetchImpl, lockManager)
  ]);

  assert.deepEqual(tokens, ["locked-csrf-token", "locked-csrf-token"]);
  assert.equal(requests.length, 1);
  assert.equal(lockRequests.length, 2);
  assert.equal(lockRequests[0].options.mode, "exclusive");
  clearCsrfToken(baseUrl);
});

test("a failed CSRF bootstrap rejects before the caller can send an unsafe request", async () => {
  const baseUrl = "https://unavailable-api.example.test/api/v1";
  clearCsrfToken(baseUrl);
  await assert.rejects(
    getCsrfToken(baseUrl, async () => ({ ok: false, status: 503 }), null),
    (error) => error.code === "CSRF_BOOTSTRAP_FAILED" && error.status === 503
  );
  clearCsrfToken(baseUrl);
});
