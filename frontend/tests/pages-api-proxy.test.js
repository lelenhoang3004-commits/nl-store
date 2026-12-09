import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../../functions/api/v1/[[path]].js";

const PAGES_ORIGIN = "https://nl-store.pages.dev";

function withFetchMock(context, mock) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  context.after(() => { globalThis.fetch = originalFetch; });
}

test("Pages API proxy targets only the fixed backend and preserves browser auth headers", async (context) => {
  let forwardedRequest;
  withFetchMock(context, async (request) => {
    forwardedRequest = request;
    return new Response("ok", { status: 200 });
  });

  const request = new Request(`${PAGES_ORIGIN}/api/v1/cart?view=summary`, {
    headers: {
      Origin: PAGES_ORIGIN,
      Cookie: "fashion_csrf_token=signed-value",
      Authorization: "Bearer qa-access-token",
      "X-CSRF-Token": "qa-csrf-token",
      "X-Auth-Audience": "customer",
      "X-Forwarded-For": "198.51.100.99",
      "X-Forwarded-Proto": "http",
      "X-Forwarded-Host": "attacker.example",
      "CF-Connecting-IP": "203.0.113.10"
    }
  });

  const response = await onRequest({ request, env: { QA_MODE: "false", QA_API_ORIGIN: "https://attacker.example" } });
  const headers = forwardedRequest.headers;

  assert.equal(response.status, 200);
  assert.equal(forwardedRequest.url, "https://nl-store.onrender.com/api/v1/cart?view=summary");
  assert.equal(headers.get("origin"), PAGES_ORIGIN);
  assert.equal(headers.get("cookie"), "fashion_csrf_token=signed-value");
  assert.equal(headers.get("authorization"), "Bearer qa-access-token");
  assert.equal(headers.get("x-csrf-token"), "qa-csrf-token");
  assert.equal(headers.get("x-auth-audience"), "customer");
  assert.equal(headers.get("x-forwarded-for"), "203.0.113.10");
  assert.equal(headers.get("x-forwarded-proto"), null);
  assert.equal(headers.get("x-forwarded-host"), null);
  assert.equal(headers.get("cf-connecting-ip"), null);
  assert.equal(forwardedRequest.redirect, "manual");
  assert.equal(forwardedRequest.cache, "no-store");
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Pages API proxy streams multipart bodies and keeps host-only cookie attributes", async (context) => {
  let receivedBody = "";
  const body = '------qa-boundary\r\nContent-Disposition: form-data; name="note"\r\n\r\nqa upload\r\n------qa-boundary--\r\n';
  withFetchMock(context, async (request) => {
    receivedBody = await request.text();
    const headers = new Headers({ "Content-Type": "application/json" });
    headers.append("Set-Cookie", "fashion_csrf_token=qa-signed; Domain=nl-store.onrender.com; Path=/; HttpOnly; Secure; SameSite=None");
    headers.append("Set-Cookie", "fashion_customer_refresh_token=qa-refresh; Domain=nl-store.onrender.com; Path=/api/v1/auth; HttpOnly; Secure; SameSite=None");
    return new Response(JSON.stringify({ success: true }), { status: 201, headers });
  });

  const request = new Request(`${PAGES_ORIGIN}/api/v1/uploads/images`, {
    method: "POST",
    headers: {
      Origin: PAGES_ORIGIN,
      "Content-Type": "multipart/form-data; boundary=----qa-boundary",
      "Content-Length": String(new TextEncoder().encode(body).length),
      "X-CSRF-Token": "qa-csrf-token"
    },
    body
  });

  const response = await onRequest({ request, env: {} });
  const setCookies = response.headers.getSetCookie();

  assert.equal(receivedBody, body);
  assert.equal(response.status, 201);
  assert.equal(setCookies.length, 2);
  assert.match(setCookies[0], /Path=\/; HttpOnly; Secure; SameSite=None/);
  assert.match(setCookies[1], /Path=\/api\/v1\/auth; HttpOnly; Secure; SameSite=None/);
  assert.equal(setCookies.some((cookie) => /Domain=/i.test(cookie)), false);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Pages API proxy returns redirects without following OAuth destinations", async (context) => {
  let requestRedirectMode;
  const location = "https://accounts.google.com/o/oauth2/v2/auth?state=qa-state";
  withFetchMock(context, async (request) => {
    requestRedirectMode = request.redirect;
    return new Response(null, { status: 302, headers: { Location: location } });
  });

  const request = new Request(`${PAGES_ORIGIN}/api/v1/auth/google`, { method: "GET" });
  const response = await onRequest({ request, env: {} });

  assert.equal(requestRedirectMode, "manual");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), location);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Pages OAuth start preserves the same-origin callback and host-only state cookie", async (context) => {
  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.searchParams.set("redirect_uri", `${PAGES_ORIGIN}/api/v1/auth/google/callback`);
  authorizationUrl.searchParams.set("state", "synthetic-state-value");
  withFetchMock(context, async () => {
    const headers = new Headers({ Location: authorizationUrl.toString() });
    headers.append(
      "Set-Cookie",
      "fashion_oauth_google_state=s%3Asynthetic-state.signed; Domain=nl-store.onrender.com; Max-Age=600; Path=/api/v1/auth/google/callback; HttpOnly; Secure; SameSite=Lax"
    );
    return new Response(null, { status: 302, headers });
  });

  const response = await onRequest({
    request: new Request(`${PAGES_ORIGIN}/api/v1/auth/google`),
    env: {}
  });
  const location = new URL(response.headers.get("location"));
  const stateCookies = response.headers.getSetCookie();

  assert.equal(response.status, 302);
  assert.equal(location.hostname, "accounts.google.com");
  assert.equal(location.searchParams.get("redirect_uri"), `${PAGES_ORIGIN}/api/v1/auth/google/callback`);
  assert.equal(location.searchParams.get("state"), "synthetic-state-value");
  assert.equal(stateCookies.length, 1);
  assert.match(stateCookies[0], /^fashion_oauth_google_state=/);
  assert.match(stateCookies[0], /Max-Age=600/);
  assert.match(stateCookies[0], /Path=\/api\/v1\/auth\/google\/callback/);
  assert.match(stateCookies[0], /HttpOnly; Secure; SameSite=Lax/);
  assert.equal(/;\s*Domain=/i.test(stateCookies[0]), false);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Pages API proxy streams SSE and preserves upstream status and headers", async (context) => {
  let enqueueChunk;
  const stream = new ReadableStream({
    start(controller) {
      enqueueChunk = (chunk) => controller.enqueue(new TextEncoder().encode(chunk));
    }
  });
  withFetchMock(context, async () => new Response(stream, {
    status: 206,
    statusText: "Partial Content",
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" }
  }));

  const request = new Request(`${PAGES_ORIGIN}/api/v1/chatbot/message/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "synthetic" })
  });
  const response = await onRequest({ request, env: {} });
  const reader = response.body.getReader();
  const firstRead = reader.read();
  enqueueChunk("data: first\n\n");
  const first = await firstRead;
  enqueueChunk("data: second\n\n");
  const second = await reader.read();

  assert.equal(response.status, 206);
  assert.equal(response.statusText, "Partial Content");
  assert.equal(response.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.equal(response.headers.get("x-accel-buffering"), "no");
  assert.equal(new TextDecoder().decode(first.value), "data: first\n\n");
  assert.equal(new TextDecoder().decode(second.value), "data: second\n\n");
  await reader.cancel();
});

test("Pages API proxy streams binary downloads and preserves attachment headers", async (context) => {
  const expectedBytes = new Uint8Array([0, 1, 127, 128, 254, 255]);
  withFetchMock(context, async () => new Response(expectedBytes, {
    status: 206,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="return-evidence.pdf"',
      "Content-Range": "bytes 0-5/6"
    }
  }));

  const request = new Request(`${PAGES_ORIGIN}/api/v1/returns/customer/evidence/qa-file`, {
    headers: { Authorization: "Bearer qa-access-token" }
  });
  const response = await onRequest({ request, env: {} });

  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="return-evidence.pdf"');
  assert.equal(response.headers.get("content-range"), "bytes 0-5/6");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), expectedBytes);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("Pages API proxy rejects non-API paths and invalid local QA targets without fetching", async (context) => {
  let fetchCount = 0;
  withFetchMock(context, async () => { fetchCount += 1; return new Response("unexpected"); });

  const wrongPath = await onRequest({ request: new Request(`${PAGES_ORIGIN}/uploads/private.png`), env: {} });
  const invalidQaTarget = await onRequest({
    request: new Request(`${PAGES_ORIGIN}/api/v1/health`),
    env: { QA_MODE: "true", QA_API_ORIGIN: "https://evil.example" }
  });
  const localQaTarget = await onRequest({
    request: new Request(`${PAGES_ORIGIN}/api/v1/health`),
    env: { QA_MODE: "true", QA_API_ORIGIN: "http://127.0.0.1:5002" }
  });

  assert.equal(wrongPath.status, 404);
  assert.equal(invalidQaTarget.status, 503);
  assert.equal(localQaTarget.status, 200);
  assert.equal(fetchCount, 1);
});

test("Pages API proxy reports an upstream outage without retrying the request", async (context) => {
  let fetchCount = 0;
  withFetchMock(context, async () => {
    fetchCount += 1;
    throw new Error("Synthetic upstream disconnect");
  });

  const response = await onRequest({
    request: new Request(`${PAGES_ORIGIN}/api/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "qa-order-attempt-0001" },
      body: JSON.stringify({ synthetic: true })
    }),
    env: {}
  });

  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "API_PROXY_UPSTREAM_UNAVAILABLE");
  assert.equal(response.headers.get("retry-after"), "5");
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.equal(fetchCount, 1);
});
