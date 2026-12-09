import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.CSRF_ENABLED = "true";
const { csrfProtection } = await import("../middleware/csrf.middleware.js");
const { authenticateMomoIpnSignature } = await import("../middleware/momo-ipn-signature.middleware.js");
const { verifyMomoIpnSignature } = await import("../utils/momo-ipn-signature.util.js");
const { PaymentService } = await import("../services/payment.service.js");

function createSignedPayload(overrides = {}) {
  const payload = {
    amount: 320000,
    extraData: "",
    message: "Success",
    orderId: "qa-order-1",
    orderInfo: "QA payment",
    orderType: "momo_wallet",
    partnerCode: "QA_PARTNER",
    payType: "webApp",
    requestId: "qa-request-1",
    responseTime: 1733740000000,
    resultCode: 0,
    transId: "qa-transaction-1",
    ...overrides
  };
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
  payload.signature = crypto.createHmac("sha256", process.env.MOMO_SECRET_KEY).update(rawSignature).digest("hex");
  return payload;
}

test("only a valid signed MoMo IPN for the configured partner bypasses browser CSRF", (context) => {
  const previous = {
    secret: process.env.MOMO_SECRET_KEY,
    access: process.env.MOMO_ACCESS_KEY,
    partner: process.env.MOMO_PARTNER_CODE
  };
  context.after(() => {
    if (previous.secret === undefined) delete process.env.MOMO_SECRET_KEY; else process.env.MOMO_SECRET_KEY = previous.secret;
    if (previous.access === undefined) delete process.env.MOMO_ACCESS_KEY; else process.env.MOMO_ACCESS_KEY = previous.access;
    if (previous.partner === undefined) delete process.env.MOMO_PARTNER_CODE; else process.env.MOMO_PARTNER_CODE = previous.partner;
  });
  process.env.MOMO_SECRET_KEY = "local-qa-momo-signing-secret";
  process.env.MOMO_ACCESS_KEY = "qa-access-key";
  process.env.MOMO_PARTNER_CODE = "QA_PARTNER";

  const request = {
    method: "POST",
    originalUrl: "/api/v1/payments/momo/ipn",
    body: createSignedPayload(),
    signedCookies: {},
    headers: {}
  };
  assert.equal(verifyMomoIpnSignature(request.body), true);
  let authenticated = false;
  authenticateMomoIpnSignature(request, {}, (error) => { assert.ifError(error); authenticated = true; });
  assert.equal(authenticated, true);

  let csrfPassed = false;
  csrfProtection(request, {}, (error) => { assert.ifError(error); csrfPassed = true; });
  assert.equal(csrfPassed, true);

  const invalid = { ...request, originalUrl: "/api/v1/payments/momo/ipn", body: { ...request.body, amount: 320001 } };
  let invalidError;
  authenticateMomoIpnSignature(invalid, {}, (error) => { invalidError = error; });
  assert.equal(invalidError?.code, "INVALID_MOMO_SIGNATURE");
  let csrfError;
  csrfProtection(invalid, {}, (error) => { csrfError = error; });
  assert.equal(csrfError?.code, "CSRF_TOKEN_INVALID");

  const wrongPartner = { ...request, body: createSignedPayload({ partnerCode: "ANOTHER_PARTNER" }) };
  let partnerError;
  authenticateMomoIpnSignature(wrongPartner, {}, (error) => { partnerError = error; });
  assert.equal(partnerError?.code, "INVALID_MOMO_PARTNER");
});

test("a signed request on a different endpoint cannot use the IPN CSRF exception", (context) => {
  const previousSecret = process.env.MOMO_SECRET_KEY;
  const previousPartner = process.env.MOMO_PARTNER_CODE;
  context.after(() => {
    if (previousSecret === undefined) delete process.env.MOMO_SECRET_KEY; else process.env.MOMO_SECRET_KEY = previousSecret;
    if (previousPartner === undefined) delete process.env.MOMO_PARTNER_CODE; else process.env.MOMO_PARTNER_CODE = previousPartner;
  });
  process.env.MOMO_SECRET_KEY = "local-qa-momo-signing-secret";
  process.env.MOMO_PARTNER_CODE = "QA_PARTNER";
  const request = { method: "POST", originalUrl: "/api/v1/orders", body: createSignedPayload(), signedCookies: {}, headers: {} };
  authenticateMomoIpnSignature(request, {}, (error) => { assert.ifError(error); });
  let csrfError;
  csrfProtection(request, {}, (error) => { csrfError = error; });
  assert.equal(csrfError?.code, "CSRF_TOKEN_INVALID");
});

test("a repeated valid MoMo callback does not update a paid transaction twice", async (context) => {
  const previous = {
    secret: process.env.MOMO_SECRET_KEY,
    access: process.env.MOMO_ACCESS_KEY,
    partner: process.env.MOMO_PARTNER_CODE
  };
  context.after(() => {
    if (previous.secret === undefined) delete process.env.MOMO_SECRET_KEY; else process.env.MOMO_SECRET_KEY = previous.secret;
    if (previous.access === undefined) delete process.env.MOMO_ACCESS_KEY; else process.env.MOMO_ACCESS_KEY = previous.access;
    if (previous.partner === undefined) delete process.env.MOMO_PARTNER_CODE; else process.env.MOMO_PARTNER_CODE = previous.partner;
  });
  process.env.MOMO_SECRET_KEY = "local-qa-momo-signing-secret";
  process.env.MOMO_ACCESS_KEY = "qa-access-key";
  process.env.MOMO_PARTNER_CODE = "QA_PARTNER";

  const transaction = {
    id: 17,
    orderId: 54,
    amount: 320000,
    currency: "VND",
    method: "momo",
    status: "pending",
    metadata: { paymentGuide: { momoOrderId: "qa-order-1", requestId: "qa-request-1" } }
  };
  let statusUpdates = 0;
  const repository = {
    async findByMomoIdentifiers() { return { toJSON: () => ({ ...transaction }) }; },
    async findOrderForPayment() { return { id: 54, order_code: "ORD-QA-MOMO", payment_status: "paid", payment_method: "momo", grand_total: 320000 }; }
  };
  const service = new PaymentService(repository, {});
  service.updatePaymentStatus = async (_id, status, _actorId, options) => {
    statusUpdates += 1;
    transaction.status = status;
    transaction.metadata = options.metadata;
    return { ...transaction };
  };

  const payload = createSignedPayload();
  const first = await service.handleMomoIpn(payload);
  const replay = await service.handleMomoIpn(payload);

  assert.equal(first.actualTransactionStatus, "paid");
  assert.equal(replay.actualTransactionStatus, "paid");
  assert.equal(statusUpdates, 1, "the replay returns the paid result without applying another payment update");
});
