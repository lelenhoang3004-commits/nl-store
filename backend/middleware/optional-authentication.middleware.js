import { verifyAccessToken } from "../utils/jwt.util.js";
import { parseBearerToken } from "../utils/token.util.js";

export function optionalAuthenticate(request, response, next) {
  const token = parseBearerToken(request.headers.authorization || "");

  if (!token) {
    request.user = null;
    return next();
  }

  try {
    const payload = verifyAccessToken(token);
    const role = payload.role;
    const sessionAudience = payload.sessionAudience
      || (role === "ADMIN" || role === "STAFF" ? "admin" : role === "SHIPPER" ? "shipper" : "customer");
    request.user = {
      id: payload.sub,
      role,
      permissions: payload.permissions || [],
      sessionAudience
    };
  } catch {
    request.user = null;
  }

  return next();
}
