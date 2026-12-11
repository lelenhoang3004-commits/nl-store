/**
 * Base controller.
 * Feature controllers can extend this class to keep HTTP responses consistent.
 */
import { ApiResponse } from "../utils/api-response.util.js";
import { UploadService } from "../services/upload.service.js";
import { appConfig } from "../config/app.config.js";

const privateMediaSigner = new UploadService();

export class BaseController {
  sendSuccess(response, data = null, message = "Success", statusCode = 200, meta = null) {
    const result = ApiResponse.success(data, message, meta, statusCode);
    const transformed = transformPrivateMedia(result, response.locals?.authenticatedPrincipal || null);
    if (transformed.containsPrivateMedia) {
      response.set("Cache-Control", "private, no-store, max-age=0");
      response.set("Vary", "Authorization, Cookie");
      response.set("X-Content-Type-Options", "nosniff");
      response.set("Referrer-Policy", "no-referrer");
    }
    return response.status(statusCode).json(transformed.value);
  }
}

function transformPrivateMedia(value, principal = null) {
  let containsPrivateMedia = false;
  const visit = (item) => {
    if (Array.isArray(item)) return item.map(visit);
    if (!item || typeof item !== "object") {
      if (typeof item !== "string") return item;
      const key = privateKeyFromReference(item);
      if (!key) return item;
      containsPrivateMedia = true;
      try { return privateMediaSigner.createPrivateMediaUrl(key, { allowLegacy: !key.startsWith("private/"), principal }); }
      catch { return null; }
    }
    const result = {};
    const key = privateKeyFromObject(item);
    for (const [name, child] of Object.entries(item)) {
      if (name === "proofImageUrl" && typeof child === "string" && !child.startsWith("private-media://")) {
        const legacyShippingKey = privateShippingKeyFromReference(child);
        if (legacyShippingKey) {
          containsPrivateMedia = true;
          try { result[name] = privateMediaSigner.createPrivateMediaUrl(legacyShippingKey, { allowLegacyShipping: true, principal }); }
          catch { result[name] = null; }
          continue;
        }
      }
      if (["objectKey", "object_key", "key"].includes(name) && key) {
        result[name] = child;
        continue;
      }
      if (name === "url" && key) {
        containsPrivateMedia = true;
        try { result[name] = privateMediaSigner.createPrivateMediaUrl(key, { allowLegacy: !key.startsWith("private/"), principal }); }
        catch { result[name] = null; }
        continue;
      }
      result[name] = visit(child);
    }
    if (!key && typeof item.url === "string") {
      const legacyKey = privateKeyFromReference(item.url);
      if (legacyKey) {
        containsPrivateMedia = true;
        try { result.url = privateMediaSigner.createPrivateMediaUrl(legacyKey, { allowLegacy: true, principal }); }
        catch { result.url = null; }
      }
    }
    return result;
  };
  return { value: visit(value), containsPrivateMedia };
}

function privateKeyFromObject(item) {
  const candidate = String(item.objectKey || item.object_key || "");
  if (candidate.startsWith("private/")) return candidate;
  return privateKeyFromReference(item.url);
}

function privateKeyFromReference(value) {
  const input = String(value || "");
  if (input.startsWith("private-media://")) return input.slice("private-media://".length);
  try {
    const url = new URL(input);
    const publicOrigin = new URL(appConfig.r2PublicUrl);
    if (url.origin !== publicOrigin.origin) return null;
    const pathname = url.pathname;
    const marker = pathname.match(/(?:^|\/)([^/]+\/(?:reviews|support|returns)\/[A-Za-z0-9-]+\.(?:webp|mp4|webm))$/i);
    return marker?.[1] || null;
  } catch { return null; }
}

function privateShippingKeyFromReference(value) {
  try {
    const url = new URL(String(value || ""));
    const publicOrigin = new URL(appConfig.r2PublicUrl);
    if (url.origin !== publicOrigin.origin) return null;
    const root = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
    const match = url.pathname.match(new RegExp(`^/${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([A-Za-z0-9-]+\\.(?:jpg|jpeg|png|webp))$`, "i"));
    return match ? `${root}/${match[1]}` : null;
  } catch { return null; }
}
