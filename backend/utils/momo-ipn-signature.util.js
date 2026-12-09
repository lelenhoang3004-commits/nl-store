import crypto from "node:crypto";

export function verifyMomoIpnSignature(payload = {}) {
  const secretKey = process.env.MOMO_SECRET_KEY || "";
  if (!secretKey || !payload.signature) return false;

  const rawSignature = [
    "accessKey=" + (process.env.MOMO_ACCESS_KEY || ""),
    "amount=" + String(payload.amount ?? ""),
    "extraData=" + String(payload.extraData ?? ""),
    "message=" + String(payload.message ?? ""),
    "orderId=" + String(payload.orderId ?? ""),
    "orderInfo=" + String(payload.orderInfo ?? ""),
    "orderType=" + String(payload.orderType ?? ""),
    "partnerCode=" + String(payload.partnerCode ?? ""),
    "payType=" + String(payload.payType ?? ""),
    "requestId=" + String(payload.requestId ?? ""),
    "responseTime=" + String(payload.responseTime ?? ""),
    "resultCode=" + String(payload.resultCode ?? ""),
    "transId=" + String(payload.transId ?? "")
  ].join("&");
  const expected = Buffer.from(crypto.createHmac("sha256", secretKey).update(rawSignature).digest("hex"));
  const received = Buffer.from(String(payload.signature));
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}
