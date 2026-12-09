import test from "node:test";
import assert from "node:assert/strict";
import { clearCsrfToken, fetchWithCsrf, getCsrfToken } from "../assets/js/csrf-token.js";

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
  assert.equal(requests[0].options.cache, "no-store");

  clearCsrfToken(baseUrl);
});

test("an empty bootstrap token fails closed before the unsafe request is sent", async () => {
  const baseUrl = "https://empty-api.example.test/api/v1";
  clearCsrfToken(baseUrl);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return { ok: true, async json() { return { data: { csrfToken: "   " } }; } };
  };
  await assert.rejects(getCsrfToken(baseUrl, fetchImpl, null), (error) => error.code === "CSRF_TOKEN_MISSING");
  assert.equal(calls.length, 1, "only the safe bootstrap GET is sent");
  clearCsrfToken(baseUrl);
});

test("only an explicit CSRF rejection refreshes the token and retries once", async () => {
  const baseUrl = "https://retry-api.example.test/api/v1";
  clearCsrfToken(baseUrl);
  const calls = [];
  let bootstrapCount = 0;
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (String(url).endsWith("/security/csrf-token")) {
      bootstrapCount += 1;
      return { ok: true, async json() { return { data: { csrfToken: `csrf-token-${bootstrapCount}` } }; } };
    }
    if (calls.filter((call) => call.url === "https://retry-api.example.test/api/v1/orders").length === 1) {
      return {
        status: 403,
        clone() { return { async json() { return { error: { code: "CSRF_TOKEN_INVALID" } }; } }; }
      };
    }
    return { status: 200, ok: true };
  };

  const response = await fetchWithCsrf(baseUrl, `${baseUrl}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "12345678-1234-4234-8234-123456789012" },
    body: JSON.stringify({ qa: true })
  }, { fetchImpl });
  assert.equal(response.status, 200);
  const orderCalls = calls.filter((call) => call.url === `${baseUrl}/orders`);
  assert.equal(bootstrapCount, 2);
  assert.equal(orderCalls.length, 2);
  assert.equal(orderCalls[0].options.headers.get("X-CSRF-Token"), "csrf-token-1");
  assert.equal(orderCalls[1].options.headers.get("X-CSRF-Token"), "csrf-token-2");
  assert.equal(orderCalls[1].options.body, orderCalls[0].options.body, "a CSRF-only retry replays the same request body");
  assert.equal(orderCalls[1].options.headers.get("Idempotency-Key"), "12345678-1234-4234-8234-123456789012", "a retry keeps the original idempotency key");
  clearCsrfToken(baseUrl);
});

test("a generic forbidden response is never retried", async () => {
  const baseUrl = "https://forbidden-api.example.test/api/v1";
  clearCsrfToken(baseUrl);
  let unsafeCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).endsWith("/security/csrf-token")) {
      return { ok: true, async json() { return { data: { csrfToken: "csrf-token-valid" } }; } };
    }
    unsafeCalls += 1;
    return { status: 403, clone() { return { async json() { return { error: { code: "ROLE_FORBIDDEN" } }; } }; } };
  };
  const response = await fetchWithCsrf(baseUrl, `${baseUrl}/admin/orders`, { method: "DELETE" }, { fetchImpl });
  assert.equal(response.status, 403);
  assert.equal(unsafeCalls, 1);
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
