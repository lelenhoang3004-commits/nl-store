import { appConfig } from "../config/app.config.js";
import { AppError } from "../utils/app-error.util.js";
import { verifyMomoIpnSignature } from "../utils/momo-ipn-signature.util.js";

const verifiedMomoIpnRequests = new WeakSet();

export function authenticateMomoIpnSignature(request, response, next) {
  const expectedPath = `${appConfig.apiPrefix}/payments/momo/ipn`;
  const requestPath = String(request.originalUrl || "").split("?", 1)[0];
  if (request.method !== "POST" || requestPath !== expectedPath) return next();

  if (!verifyMomoIpnSignature(request.body || {})) {
    return next(new AppError("Invalid MoMo IPN signature.", 400, "INVALID_MOMO_SIGNATURE"));
  }
  if (String(request.body?.partnerCode || "") !== String(process.env.MOMO_PARTNER_CODE || "")) {
    return next(new AppError("Invalid MoMo partner code.", 400, "INVALID_MOMO_PARTNER"));
  }

  verifiedMomoIpnRequests.add(request);
  return next();
}

export function isVerifiedMomoIpnRequest(request) {
  return verifiedMomoIpnRequests.has(request);
}
