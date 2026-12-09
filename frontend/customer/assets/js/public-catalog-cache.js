const STORAGE_PREFIX = "nl-public-json-v1:";
const DEFAULT_TTL_MS = 60 * 1000;
const DEFAULT_MAX_STALE_MS = 24 * 60 * 60 * 1000;
const publicJsonCache = new Map();

export async function getCachedPublicJson(url, options = {}) {
  const key = String(url || "");
  const ttlMs = Math.max(0, Number(options.ttlMs ?? DEFAULT_TTL_MS));
  const maxStaleMs = Math.max(ttlMs, Number(options.maxStaleMs ?? DEFAULT_MAX_STALE_MS));
  const now = Date.now();
  let cached = publicJsonCache.get(key) || readPersistentEntry(key);
  if (cached?.promise && cached.signal?.aborted) {
    cached = cached.data ? { data: cached.data, loadedAt: cached.loadedAt, promise: null } : null;
    if (cached) publicJsonCache.set(key, cached);
    else publicJsonCache.delete(key);
  }
  const age = cached ? Math.max(0, now - cached.loadedAt) : Infinity;
  const cacheable = isPublicCatalogUrl(key) && isPublicRequest(options.fetchOptions);
  if (!cacheable) {
    const response = await fetch(key, options.fetchOptions || {});
    if (!response.ok) throw new Error(`Public request failed with status ${response.status}`);
    return response.json();
  }

  if (cached && age <= ttlMs && !options.revalidate) {
    publicJsonCache.set(key, cached);
    options.onCache?.(cached.data);
    return cached.data;
  }

  if (cached && age <= maxStaleMs && options.staleWhileRevalidate) {
    publicJsonCache.set(key, cached);
    options.onCache?.(cached.data);
    const refresh = startRefresh(key, cached, options, cacheable);
    if (options.awaitRevalidation) return refresh;
    return cached.data;
  }

  if (cached?.promise) {
    options.onCache?.(cached.data);
    return cached.promise;
  }
  return fetchAndStore(key, cached, options, cacheable);
}

export function getCachedPublicJsonSnapshot(url, options = {}) {
  const key = String(url || "");
  if (!isPublicCatalogUrl(key)) return null;
  const cached = publicJsonCache.get(key) || readPersistentEntry(key);
  if (!cached) return null;
  const maxStaleMs = Math.max(0, Number(options.maxStaleMs ?? DEFAULT_MAX_STALE_MS));
  if (Date.now() - cached.loadedAt > maxStaleMs) return null;
  return { data: cached.data, loadedAt: cached.loadedAt };
}

export function invalidateCachedPublicJson(match) {
  const predicate = !match
    ? () => true
    : typeof match === "function"
      ? match
      : (key) => key.includes(String(match));

  const keys = new Set(publicJsonCache.keys());
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const storageKey = localStorage.key(index);
      if (storageKey?.startsWith(STORAGE_PREFIX)) keys.add(storageKey.slice(STORAGE_PREFIX.length));
    }
  } catch {}

  keys.forEach((key) => {
    if (!predicate(key)) return;
    publicJsonCache.delete(key);
    try { localStorage.removeItem(`${STORAGE_PREFIX}${key}`); } catch {}
  });
}

function startRefresh(key, cached, options, cacheable) {
  if (cached.promise && !cached.signal?.aborted) return cached.promise;
  return fetchAndStore(key, cached, options, cacheable, true);
}

function fetchAndStore(key, cached, options, cacheable, isRevalidation = false) {
  if (cached?.promise && !cached.signal?.aborted) return cached.promise;

  const promise = fetch(key, { ...options.fetchOptions, credentials: "omit" })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Public request failed with status ${response.status}`);
      return response.json();
    })
    .then((data) => {
      if (publicJsonCache.get(key)?.promise !== promise) return data;
      const entry = { data, loadedAt: Date.now(), promise: null };
      publicJsonCache.set(key, entry);
      if (cacheable) writePersistentEntry(key, entry);
      if (isRevalidation) {
        try { options.onRevalidate?.(data); } catch {}
      }
      return data;
    })
    .catch((error) => {
      if (publicJsonCache.get(key)?.promise !== promise) throw error;
      if (cached?.data) {
        const retained = { data: cached.data, loadedAt: cached.loadedAt, promise: null };
        publicJsonCache.set(key, retained);
      } else {
        publicJsonCache.delete(key);
      }
      if (isRevalidation) {
        try { options.onRevalidateError?.(error); } catch {}
        if (!options.requireFresh && cached?.data) return cached.data;
      }
      throw error;
    });

  publicJsonCache.set(key, { data: cached?.data || null, loadedAt: cached?.loadedAt || 0, promise, signal: options.fetchOptions?.signal || null });
  return promise;
}

function isPublicCatalogUrl(value) {
  try {
    const baseUrl = globalThis.location?.href || "https://localhost/";
    const url = new URL(value, baseUrl);
    const configuredApiBase = globalThis.FASHION_API_BASE_URL || "";
    const configuredApiOrigin = globalThis.FASHION_API_ORIGIN || (configuredApiBase ? configuredApiBase.replace(/\/api\/v1\/?$/i, "") : "");
    const allowedOrigins = new Set();
    let apiBasePath = "/api/v1";

    if (configuredApiBase) {
      const parsedApiBase = new URL(configuredApiBase, baseUrl);
      allowedOrigins.add(parsedApiBase.origin);
      apiBasePath = parsedApiBase.pathname.replace(/\/+$/, "") || "/api/v1";
    }
    if (configuredApiOrigin) allowedOrigins.add(new URL(configuredApiOrigin, baseUrl).origin);

    const resourcePath = url.pathname.startsWith(`${apiBasePath}/`)
      ? url.pathname.slice(apiBasePath.length)
      : "";

    return (!allowedOrigins.size || allowedOrigins.has(url.origin))
      && resourcePath !== ""
      && !/\/admin\//i.test(resourcePath)
      && (/^\/products(?:\/[^/]+)?\/?$/i.test(resourcePath) || /^\/categories\/?$/i.test(resourcePath) || /^\/cms\/?$/i.test(resourcePath))
      && !url.searchParams.has("userId")
      && !url.searchParams.has("customerId");
  } catch {
    return false;
  }
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("storage", (event) => {
    if (event.key === null) {
      publicJsonCache.clear();
      return;
    }
    if (!event.key.startsWith(STORAGE_PREFIX)) return;
    publicJsonCache.delete(event.key.slice(STORAGE_PREFIX.length));
  });
}

function isPublicRequest(fetchOptions = {}) {
  const method = String(fetchOptions.method || "GET").toUpperCase();
  if (method !== "GET" || (fetchOptions.credentials && fetchOptions.credentials !== "omit")) return false;
  const headers = new Headers(fetchOptions.headers || {});
  return !headers.has("authorization");
}

function readPersistentEntry(key) {
  if (!isPublicCatalogUrl(key)) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${key}`) || "null");
    if (parsed?.version !== 1 || !parsed.data || !Number.isFinite(parsed.loadedAt)) return null;
    const entry = { data: parsed.data, loadedAt: parsed.loadedAt, promise: null };
    publicJsonCache.set(key, entry);
    return entry;
  } catch {
    try { localStorage.removeItem(`${STORAGE_PREFIX}${key}`); } catch {}
    return null;
  }
}

function writePersistentEntry(key, entry) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({
      version: 1,
      loadedAt: entry.loadedAt,
      data: entry.data
    }));
  } catch {}
}
