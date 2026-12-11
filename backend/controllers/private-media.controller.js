import { UploadService, privateMediaCategory, privateMediaRef, verifyPrivateMediaToken } from "../services/upload.service.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import { appConfig } from "../config/app.config.js";
import { AppError } from "../utils/app-error.util.js";
import { privateMediaSessionCookieName } from "../utils/token.util.js";
import { verifyPrivateMediaSessionToken } from "../utils/jwt.util.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class PrivateMediaController {
  constructor(service = new UploadService(), repository = new AuthRepository(), config = appConfig) { this.service = service; this.repository = repository; this.config = config; }

  download = asyncHandler(async (request, response) => {
    const token = request.params.token;
    const claims = verifyPrivateMediaToken(token, this.config.jwtAccessSecret, this.config);
    const audience = String(claims?.principal?.sessionAudience || "").toLowerCase();
    const cookieName = privateMediaSessionCookieName(audience);
    const session = cookieName && request.cookies?.[cookieName]
      ? verifyPrivateMediaSessionToken(request.cookies[cookieName], this.config)
      : null;
    if (!claims || !session
      || String(session.sub) !== String(claims.principal.id)
      || String(session.role).toUpperCase() !== String(claims.principal.role).toUpperCase()
      || String(session.sessionAudience).toLowerCase() !== audience
      || Number(session.authVersion ?? 0) !== Number(claims.principal.authVersion ?? 0)) {
      throw new AppError("Private media is unavailable to this session.", 403, "PRIVATE_MEDIA_ACCESS_DENIED");
    }
    const category = privateMediaCategory(claims, this.config);
    const legacyUrl = claims.bucket === "legacy"
      ? `${String(this.config.r2PublicUrl || "").replace(/\/+$/, "")}/${String(claims.key || "").split("/").map(encodeURIComponent).join("/")}`
      : null;
    const authState = await this.repository.getPrivateMediaAccessState({
      id: session.sub,
      role: session.role,
      category,
      key: claims.key,
      mediaRef: privateMediaRef(claims.key),
      legacyUrl
    });
    if (!authState || authState.status !== "active"
      || authState.role !== String(session.role).toUpperCase()
      || authState.authVersion !== Number(session.authVersion ?? 0)) {
      throw new AppError("Private media is unavailable to this session.", 403, "PRIVATE_MEDIA_ACCESS_DENIED");
    }
    const role = String(session.role).toUpperCase();
    const permissionByCategory = {
      reviews: "review:manage",
      support: "support:view",
      returns: "returns:view",
      shipping: "shipping:view"
    };
    const customerPendingSupportUpload = role === "CUSTOMER"
      && category === "support"
      && claims.bucket === "private"
      && String(claims.key || "").startsWith(`private/support/${session.sub}/`);
    const permitted = role === "ADMIN"
      || role === "STAFF" && Array.isArray(authState.permissions) && authState.permissions.includes(permissionByCategory[category])
      || role === "CUSTOMER" && (authState.resourceAllowed || customerPendingSupportUpload)
      || role === "SHIPPER" && ["shipping", "returns"].includes(category) && authState.resourceAllowed;
    if (!permitted) throw new AppError("Private media is unavailable to this session.", 403, "PRIVATE_MEDIA_ACCESS_DENIED");
    const principal = { id: session.sub, role: session.role, sessionAudience: session.sessionAudience, authVersion: Number(session.authVersion ?? 0) };
    const media = await this.service.getPrivateMedia(token, request.headers.range || null, principal);
    response.status(media.statusCode);
    const headers = {
      "Content-Type": media.contentType,
      "Cache-Control": "private, no-store, max-age=0",
      "CDN-Cache-Control": "no-store",
      "Surrogate-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "Content-Disposition": "inline"
    };
    headers["Accept-Ranges"] = "bytes";
    if (media.contentRange) headers["Content-Range"] = media.contentRange;
    if (media.contentLength != null) headers["Content-Length"] = String(media.contentLength);
    response.set(headers);
    media.body.on("error", (error) => response.destroy(error));
    media.body.pipe(response);
  });
}
