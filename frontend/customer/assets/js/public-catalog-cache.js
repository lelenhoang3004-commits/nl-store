const STORAGE_PREFIX = "nl-public-json-v1:";
const DEFAULT_TTL_MS = 60 * 1000;
const DEFAULT_MAX_STALE_MS = 24 * 60 * 60 * 1000;
const publicJsonCache = new Map();

export async function getCachedPublicJson(url, options = {}) {
  const key = String(url || "");
  const ttlMs = Math.max(0, Number(options.ttlMs ?? DEFAULT_TTL_MS));
  const maxStaleMs = Math.max(ttlMs, Number(options.maxStaleMs ?? DEFAULT_MAX_STALE_MS));
  const now = Date.now();
  const cached = publicJsonCache.get(key) || readPersistentEntry(key);
  const age = cached ? Math.max(0, now - cached.loadedAt) : Infinity;
  const cacheable = isPublicCatalogUrl(key) && isPublicRequest(options.fetchOptions);
  if (!cacheable) {
    const response = await fetch(key, options.fetchOptions || {});
    if (!response.ok) throw new Error(`Public request failed with status ${response.status}`);
    return response.json();
  }

  if (cached && age <= ttlMs && !options.revalidate) {
    publicJsonCache.set(key, cached);
    return cached.data;
  }

  if (cached && age <= maxStaleMs && options.staleWhileRevalidate) {
    publicJsonCache.set(key, cached);
    startRefresh(key, cached, options, cacheable);
    return cached.data;
  }

  if (cached?.promise) return cached.promise;
  return fetchAndStore(key, cached, options, cacheable);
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
  if (cached.promise) return cached.promise;
  const entry = { ...cached, promise: null };
  const promise = fetchAndStore(key, entry, options, cacheable)
    .then((data) => {
      options.onRevalidate?.(data);
      return data;
    })
    .catch(() => cached.data);
  entry.promise = promise;
  publicJsonCache.set(key, entry);
  return promise;
}

function fetchAndStore(key, cached, options, cacheable) {
  if (cached?.promise) return cached.promise;

  const promise = fetch(key, options.fetchOptions || {})
    .then(async (response) => {
      if (!response.ok) throw new Error(`Public request failed with status ${response.status}`);
      return response.json();
    })
    .then((data) => {
      const entry = { data, loadedAt: Date.now(), promise: null };
      publicJsonCache.set(key, entry);
      if (cacheable) writePersistentEntry(key, entry);
      return data;
    })
    .catch((error) => {
      if (cached?.data) {
        const retained = { data: cached.data, loadedAt: cached.loadedAt, promise: null };
        publicJsonCache.set(key, retained);
      } else {
        publicJsonCache.delete(key);
      }
      throw error;
    });

  publicJsonCache.set(key, { data: cached?.data || null, loadedAt: cached?.loadedAt || 0, promise });
  return promise;
}

function isPublicCatalogUrl(value) {
  try {
    const url = new URL(value, globalThis.location?.href || "https://localhost/");
    const configuredApi = globalThis.FASHION_API_BASE_URL || "";
    const apiOrigin = globalThis.FASHION_API_ORIGIN || (configuredApi ? configuredApi.replace(/\/api\/v1\/?$/i, "") : "");
    const allowedOrigin = apiOrigin ? new URL(apiOrigin, globalThis.location?.href || "https://localhost/").origin : "";
    return (!allowedOrigin || url.origin === allowedOrigin)
      && !/\/admin\//i.test(url.pathname)
      && /\/(products|categories)\/?$/i.test(url.pathname)
      && !url.searchParams.has("userId")
      && !url.searchParams.has("customerId");
  } catch {
    return false;
  }
}

function isPublicRequest(fetchOptions = {}) {
  const method = String(fetchOptions.method || "GET").toUpperCase();
  if (method !== "GET" || fetchOptions.credentials === "include") return false;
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
