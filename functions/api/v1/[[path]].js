const LIVE_BACKEND_ORIGIN = "https://nl-store.onrender.com";
const API_PREFIX = "/api/v1";

const HOP_BY_HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
];

const UNTRUSTED_FORWARD_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-prefix",
  "x-forwarded-proto",
  "x-real-ip",
  "cf-connecting-ip"
];

export async function onRequest({ request, env }) {
  const incomingUrl = new URL(request.url);
  if (incomingUrl.pathname !== API_PREFIX && !incomingUrl.pathname.startsWith(`${API_PREFIX}/`)) {
    return jsonError(404, "API_ROUTE_NOT_FOUND", "API route not found.");
  }

  let backendOrigin;
  try {
    backendOrigin = resolveBackendOrigin(env || {});
  } catch {
    return jsonError(503, "API_PROXY_CONFIGURATION_INVALID", "API service is unavailable.");
  }

  const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, backendOrigin);
  const headers = new Headers(request.headers);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  for (const name of UNTRUSTED_FORWARD_HEADERS) headers.delete(name);
  headers.delete("host");
  headers.delete("content-length");

  const clientIp = request.headers.get("CF-Connecting-IP");
  if (isValidIpAddress(clientIp)) headers.set("X-Forwarded-For", clientIp);

  const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase());
  const privateRequest = hasBody
    || headers.has("cookie")
    || headers.has("authorization")
    || incomingUrl.pathname.includes("/auth/")
    || incomingUrl.pathname.endsWith("/security/csrf-token");

  if (privateRequest) headers.set("Cache-Control", "no-store");

  const upstreamInit = {
    method: request.method,
    headers,
    redirect: "manual",
    ...(privateRequest ? { cache: "no-store" } : {}),
    ...(request.signal ? { signal: request.signal } : {})
  };

  if (hasBody) {
    upstreamInit.body = request.body;
    upstreamInit.duplex = "half";
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(new Request(upstreamUrl, upstreamInit));
  } catch {
    return jsonError(502, "API_PROXY_UPSTREAM_UNAVAILABLE", "API service is temporarily unavailable.", {
      "Retry-After": "5"
    });
  }

  return preserveUpstreamResponse(upstreamResponse, privateRequest);
}

function resolveBackendOrigin(env) {
  if (env.QA_MODE !== "true") return LIVE_BACKEND_ORIGIN;

  const qaOrigin = new URL(String(env.QA_API_ORIGIN || ""));
  const localHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
  if (qaOrigin.protocol !== "http:" || !localHosts.has(qaOrigin.hostname.toLowerCase())) {
    throw new Error("Local QA proxy targets must use loopback HTTP.");
  }
  return qaOrigin.origin;
}

function preserveUpstreamResponse(upstreamResponse, privateRequest) {
  const headers = new Headers(upstreamResponse.headers);
  const setCookies = getSetCookieHeaders(upstreamResponse.headers)
    .map((cookie) => cookie.replace(/;\s*Domain=[^;]+/ig, ""));

  if (setCookies.length) {
    headers.delete("set-cookie");
    for (const cookie of setCookies) headers.append("Set-Cookie", cookie);
  }

  if (privateRequest || setCookies.length) {
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("Pragma", "no-cache");
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers
  });
}

function getSetCookieHeaders(headers) {
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  if (typeof headers.getAll === "function") {
    try { return headers.getAll("Set-Cookie"); } catch {}
  }
  const cookie = headers.get("Set-Cookie");
  return cookie ? [cookie] : [];
}

function isValidIpAddress(value) {
  const ip = String(value || "").trim();
  if (!ip || ip.length > 64) return false;

  const ipv4 = ip.split(".");
  if (ipv4.length === 4 && ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return true;
  return ip.includes(":") && /^[0-9a-f:]+$/i.test(ip);
}

function jsonError(status, code, message, extraHeaders = {}) {
  return Response.json({
    success: false,
    statusCode: status,
    message,
    error: { code, details: null }
  }, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders
    }
  });
}
