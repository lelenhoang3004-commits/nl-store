import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import test from "node:test";
import sharp from "sharp";
import { UploadService, signPrivateMediaToken, verifyPrivateMediaToken } from "../services/upload.service.js";
import { privateMediaSessionCookieName, setPrivateMediaSessionCookie } from "../utils/token.util.js";
import { signPrivateMediaSessionToken } from "../utils/jwt.util.js";
import { PrivateMediaController } from "../controllers/private-media.controller.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import { safeRequestPath } from "../utils/request-log.util.js";

const privateConfig = {
  apiPrefix: "/api/v1",
  env: "test",
  isProduction: false,
  jwtIssuer: "fashion-store-api",
  jwtAudience: "fashion-store-admin",
  jwtAccessSecret: "local-private-media-test-secret",
  r2AccessKeyId: "public-test-key",
  r2SecretAccessKey: "public-test-secret",
  r2BucketName: "nl-public-test",
  r2PrivateAccessKeyId: "private-test-key",
  r2PrivateSecretAccessKey: "private-test-secret",
  r2PrivateBucketName: "nl-private-test",
  privateMediaWritesEnabled: true,
  r2Endpoint: "https://r2.example.invalid",
  r2PublicUrl: "https://cdn.example.invalid",
  r2Region: "auto",
  r2Folder: "products"
};
const customerA = { id: "42", role: "CUSTOMER", sessionAudience: "customer", authVersion: 0 };
const customerB = { id: "43", role: "CUSTOMER", sessionAudience: "customer", authVersion: 0 };
const admin = { id: "5", role: "ADMIN", sessionAudience: "admin", authVersion: 0 };
const shipper = { id: "7", role: "SHIPPER", sessionAudience: "shipper", authVersion: 0 };

async function tinyPng() {
  return sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 40, g: 80, b: 120 } } }).png().toBuffer();
}

test("private support media uses only the private bucket and private no-store metadata", async () => {
  const sent = [];
  const service = new UploadService({ config: privateConfig, privateS3Client: { send: async (command) => { sent.push(command); return {}; } } });
  const item = await service.createSupportMediaPayload({ originalname: "proof.png", mimetype: "image/png", buffer: await tinyPng(), size: 100 }, 42, customerA);

  assert.match(item.objectKey, /^private\/support\/42\//);
  assert.equal(item.url, `private-media://${item.objectKey}`);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].input.Bucket, "nl-private-test");
  assert.equal(sent[0].input.CacheControl, "private, no-store, max-age=0");
  assert.doesNotMatch(item.previewUrl, /private\/support\/42/);
  const token = item.previewUrl.split("/").at(-1);
  assert.equal(verifyPrivateMediaToken(token, privateConfig.jwtAccessSecret, privateConfig).key, item.objectKey);
  assert.deepEqual(verifyPrivateMediaToken(token, privateConfig.jwtAccessSecret, privateConfig).principal, customerA);
});

test("review, return, support, and shipping upload helpers never send private media to the public bucket", async () => {
  const uploaded = [];
  const service = new UploadService({ config: privateConfig, privateS3Client: { send: async (command) => { uploaded.push(command); return {}; } } });
  const image = { originalname: "synthetic.png", mimetype: "image/png", buffer: await tinyPng(), size: 100 };
  const review = await service.createReviewMediaPayload(image, "image", 42, customerA);
  const returned = await service.createReturnMediaPayload(image, "image", 42, customerA);
  const support = await service.createSupportMediaPayload(image, 42, customerA);
  const shipping = await service.createShippingMediaPayload(image, 7, shipper);

  assert.match(review.objectKey, /^private\/reviews\/42\//);
  assert.match(returned.objectKey, /^private\/returns\/42\//);
  assert.match(support.objectKey, /^private\/support\/42\//);
  assert.match(shipping.objectKey, /^private\/shipping\/7\//);
  assert.equal(uploaded.length, 4);
  assert.ok(uploaded.every((command) => command.input.Bucket === "nl-private-test"));
  assert.ok(uploaded.every((command) => command.input.CacheControl === "private, no-store, max-age=0"));
  for (const payload of [review, returned, support, shipping]) {
    assert.deepEqual(verifyPrivateMediaToken(payload.previewUrl.split("/").at(-1), privateConfig.jwtAccessSecret, privateConfig).principal,
      payload === shipping ? shipper : customerA);
  }
});

test("private media writes are disabled by default and fail closed across all private upload categories", async () => {
  let privateWrites = 0;
  let publicWrites = 0;
  const config = { ...privateConfig, privateMediaWritesEnabled: false };
  const service = new UploadService({
    config,
    privateS3Client: { send: async () => { privateWrites += 1; return {}; } },
    s3Client: { send: async () => { publicWrites += 1; return {}; } }
  });
  const image = { originalname: "synthetic.png", mimetype: "image/png", buffer: Buffer.from("synthetic"), size: 9 };
  const attempts = [
    () => service.createReviewMediaPayload(image, "image", 42, customerA),
    () => service.createReturnMediaPayload(image, "image", 42, customerA),
    () => service.createSupportMediaPayload(image, 42, customerA),
    () => service.createShippingMediaPayload(image, 7, shipper),
    () => service.uploadPrivateR2Object("private/support/42/test.webp", Buffer.from("synthetic"), "image/webp")
  ];

  for (const attempt of attempts) {
    await assert.rejects(attempt(), (error) => error.statusCode === 503 && error.code === "PRIVATE_MEDIA_WRITES_DISABLED");
  }
  assert.equal(privateWrites, 0);
  assert.equal(publicWrites, 0);
});

test("a forward-fix can enable private writes in a new process without changing the public bucket path", async () => {
  const privateWrites = [];
  let publicWrites = 0;
  const privateS3Client = { send: async (command) => { privateWrites.push(command); return {}; } };
  const s3Client = { send: async () => { publicWrites += 1; return {}; } };
  const disabled = new UploadService({
    config: { ...privateConfig, privateMediaWritesEnabled: false }, privateS3Client, s3Client
  });
  await assert.rejects(
    disabled.createSupportMediaPayload({ mimetype: "image/png", buffer: await tinyPng() }, 42, customerA),
    (error) => error.code === "PRIVATE_MEDIA_WRITES_DISABLED"
  );

  // Render reads environment configuration at process startup, so a forward-fix is represented by a new service instance.
  const enabled = new UploadService({
    config: { ...privateConfig, privateMediaWritesEnabled: true }, privateS3Client, s3Client
  });
  const uploaded = await enabled.createSupportMediaPayload({ mimetype: "image/png", buffer: await tinyPng() }, 42, customerA);

  assert.match(uploaded.objectKey, /^private\/support\/42\//);
  assert.equal(privateWrites.length, 1);
  assert.equal(privateWrites[0].input.Bucket, "nl-private-test");
  assert.equal(publicWrites, 0);
});

test("disabling private writes preserves private-media reads for a compatible rollback release", async () => {
  const object = Buffer.from("synthetic private evidence");
  const privateReads = [];
  const config = { ...privateConfig, privateMediaWritesEnabled: false };
  const service = new UploadService({
    config,
    privateS3Client: { send: async (command) => {
      privateReads.push(command);
      return { Body: Readable.from(object), ContentType: "image/webp", ContentLength: object.length, $metadata: { httpStatusCode: 200 } };
    } }
  });
  const token = service.createPrivateMediaUrl("private/returns/42/77777777-7777-4777-8777-777777777777.webp", { principal: customerA }).split("/").at(-1);
  const result = await service.getPrivateMedia(token, null, customerA);

  assert.equal(privateReads.length, 1);
  assert.equal(privateReads[0].input.Bucket, "nl-private-test");
  assert.equal(result.contentLength, object.length);
  assert.equal(config.privateMediaWritesEnabled, false);
});

test("disabling private writes preserves capability reads for legacy public media references", async () => {
  const publicReads = [];
  const service = new UploadService({
    config: { ...privateConfig, privateMediaWritesEnabled: false },
    s3Client: { send: async (command) => {
      publicReads.push(command);
      return { Body: Readable.from("legacy synthetic"), ContentType: "image/webp", ContentLength: 16, $metadata: { httpStatusCode: 200 } };
    } }
  });
  const token = service.createPrivateMediaUrl("products/reviews/legacy-777.webp", { allowLegacy: true, principal: customerA }).split("/").at(-1);
  const result = await service.getPrivateMedia(token, null, customerA);

  assert.equal(publicReads.length, 1);
  assert.equal(publicReads[0].input.Bucket, "nl-public-test");
  assert.equal(result.contentLength, 16);
});

test("private R2 write errors fail closed and never fall back to the public bucket", async () => {
  const storageError = new Error("synthetic R2 failure");
  let publicWrites = 0;
  const service = new UploadService({
    config: privateConfig,
    privateS3Client: { send: async () => { throw storageError; } },
    s3Client: { send: async () => { publicWrites += 1; return {}; } }
  });

  await assert.rejects(
    service.createSupportMediaPayload({ mimetype: "image/png", buffer: await tinyPng() }, 42, customerA),
    (error) => error === storageError
  );
  assert.equal(publicWrites, 0);
});

test("public product images stay in the configured public bucket with immutable public cache", async () => {
  const sent = [];
  const service = new UploadService({ config: { ...privateConfig, privateMediaWritesEnabled: false }, s3Client: { send: async (command) => { sent.push(command); return {}; } } });
  const buffer = await tinyPng();
  const image = await service.createUploadedImagePayload({ originalname: "catalog.png", mimetype: "image/png", buffer, size: buffer.length });
  assert.equal(image.url.startsWith("https://cdn.example.invalid/products/"), true);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((command) => command.input.Bucket === "nl-public-test"));
  assert.ok(sent.every((command) => command.input.CacheControl === "public, max-age=31536000, immutable"));
});

test("private media download validates the encrypted short-lived capability before R2 access", async () => {
  const calls = [];
  const service = new UploadService({ config: privateConfig, privateS3Client: { send: async (command) => {
    calls.push(command);
    return { Body: Readable.from(Buffer.from("synthetic evidence")), ContentType: "image/webp", ContentLength: 18, ContentRange: command.input.Range ? "bytes 0-8/18" : undefined, $metadata: { httpStatusCode: command.input.Range ? 206 : 200 } };
  } } });
  const url = service.createPrivateMediaUrl("private/returns/9/11111111-1111-4111-8111-111111111111.webp", { principal: customerA });
  const media = await service.getPrivateMedia(url.split("/").at(-1), null, customerA);
  assert.equal(calls[0].input.Bucket, "nl-private-test");
  assert.equal(calls[0].input.Key, "private/returns/9/11111111-1111-4111-8111-111111111111.webp");
  assert.equal(media.contentType, "image/webp");
  const partial = await service.getPrivateMedia(url.split("/").at(-1), "bytes=0-8", customerA);
  assert.equal(calls[1].input.Range, "bytes=0-8");
  assert.equal(partial.statusCode, 206);

  const invalidPathToken = signPrivateMediaToken(JSON.stringify({ key: "private/users/9/secret.webp", bucket: "private", principal: customerA, exp: Math.floor(Date.now() / 1000) + 60 }), privateConfig.jwtAccessSecret);
  const expiredToken = signPrivateMediaToken(JSON.stringify({ key: "private/returns/9/11111111-1111-4111-8111-111111111111.webp", bucket: "private", principal: customerA, exp: Math.floor(Date.now() / 1000) - 1 }), privateConfig.jwtAccessSecret);
  const before = calls.length;
  await assert.rejects(service.getPrivateMedia(`${url.split("/").at(-1)}x`, null, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(invalidPathToken, null, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(expiredToken, null, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(url.split("/").at(-1), null, customerB), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(url.split("/").at(-1), null, admin), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(url.split("/").at(-1), null, shipper), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(url.split("/").at(-1)), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(url.split("/").at(-1), "bytes=0-1,4-5", customerA), (error) => error.code === "PRIVATE_MEDIA_RANGE_INVALID");
  const bearerOnly = signPrivateMediaToken(JSON.stringify({ key: "private/returns/9/11111111-1111-4111-8111-111111111111.webp", bucket: "private", exp: Math.floor(Date.now() / 1000) + 60, iat: Math.floor(Date.now() / 1000) }), privateConfig.jwtAccessSecret);
  const overlong = signPrivateMediaToken(JSON.stringify({ key: "private/returns/9/11111111-1111-4111-8111-111111111111.webp", bucket: "private", principal: customerA, exp: Math.floor(Date.now() / 1000) + 601, iat: Math.floor(Date.now() / 1000) }), privateConfig.jwtAccessSecret);
  await assert.rejects(service.getPrivateMedia(bearerOnly, null, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(service.getPrivateMedia(overlong, null, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  assert.equal(calls.length, before);
});

test("private upload fails closed when a private bucket is missing or aliases the public bucket", async () => {
  let called = false;
  const config = { ...privateConfig, r2PrivateBucketName: "nl-public-test" };
  const service = new UploadService({ config, privateS3Client: { send: async () => { called = true; } } });
  await assert.rejects(service.createSupportMediaPayload({ mimetype: "image/png", buffer: await tinyPng() }, 42, customerA), (error) => error.code === "PRIVATE_MEDIA_STORAGE_NOT_CONFIGURED");
  assert.equal(called, false);
});

test("legacy private media can be signed only from the configured public R2 origin and category", () => {
  const service = new UploadService({ config: privateConfig });
  const url = service.createLegacyPrivateMediaUrl("https://cdn.example.invalid/products/reviews/11111111-1111-4111-8111-111111111111.webp", { category: "reviews", principal: customerA });
  const token = url.split("/").at(-1);
  assert.equal(verifyPrivateMediaToken(token, privateConfig.jwtAccessSecret, privateConfig).bucket, "legacy");
  assert.throws(() => service.createLegacyPrivateMediaUrl("https://attacker.example/products/reviews/11111111-1111-4111-8111-111111111111.webp", { category: "reviews", principal: customerA }), (error) => error.code === "PRIVATE_MEDIA_NOT_FOUND");
  assert.throws(() => service.createLegacyPrivateMediaUrl("https://cdn.example.invalid/products/returns/11111111-1111-4111-8111-111111111111.webp", { category: "reviews", principal: customerA }), (error) => error.code === "PRIVATE_MEDIA_NOT_FOUND");
});

test("private media HTTP access requires the matching audience session and current auth version", async () => {
  const calls = [];
  const service = { async getPrivateMedia(token, range, principal) { calls.push({ token, range, principal }); return { body: Readable.from(Buffer.from("ok")), contentType: "image/webp", contentLength: 2, statusCode: 200 }; } };
  const repository = { async getPrivateMediaAccessState(query) { return String(query.id) === "42" ? { authVersion: 0, role: "CUSTOMER", status: "active", permissions: [], resourceAllowed: true } : null; } };
  const upload = new UploadService({ config: privateConfig });
  const mediaToken = upload.createPrivateMediaUrl("private/reviews/42/11111111-1111-4111-8111-111111111111.webp", { principal: customerA }).split("/").at(-1);
  const mediaCookie = signPrivateMediaSessionToken({ sub: customerA.id, role: customerA.role, sessionAudience: customerA.sessionAudience, authVersion: 0 }, 600, privateConfig);
      const controller = new PrivateMediaController(service, repository, privateConfig);

  const invoke = (cookies = {}) => new Promise((resolve, reject) => {
    const response = new PassThrough();
    response.headers = {};
    response.status = function (code) { this.statusCode = code; return this; };
    response.set = function (headers) { Object.assign(this.headers, headers); return this; };
    response.once("finish", () => resolve(response));
    response.once("error", reject);
    controller.download({ params: { token: mediaToken }, headers: {}, cookies }, response, reject);
  });

  await assert.rejects(invoke(), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(invoke({ [privateMediaSessionCookieName("customer")]: signPrivateMediaSessionToken({ sub: customerB.id, role: customerB.role, sessionAudience: "customer", authVersion: 0 }, 600, privateConfig) }), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(invoke({ [privateMediaSessionCookieName("admin")]: signPrivateMediaSessionToken({ sub: admin.id, role: admin.role, sessionAudience: "admin", authVersion: 0 }, 600, privateConfig) }), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await assert.rejects(invoke({ [privateMediaSessionCookieName("customer")]: signPrivateMediaSessionToken({ sub: customerA.id, role: customerA.role, sessionAudience: "customer", authVersion: 1 }, 600, privateConfig) }), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  const staleRoleController = new PrivateMediaController(service, { async getPrivateMediaAccessState() { return { authVersion: 0, role: "ADMIN", status: "active", permissions: [], resourceAllowed: true }; } }, privateConfig);
  await assert.rejects(new Promise((resolve, reject) => {
    const response = new PassThrough();
    response.status = function (code) { this.statusCode = code; return this; };
    response.set = function () { return this; };
    response.once("finish", resolve);
    staleRoleController.download({ params: { token: mediaToken }, headers: {}, cookies: { [privateMediaSessionCookieName("customer")]: mediaCookie } }, response, reject);
  }), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  await invoke({ [privateMediaSessionCookieName("customer")]: mediaCookie });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].principal.id, customerA.id);
});

async function invokeController(controller, token, principal) {
  const response = new PassThrough();
  response.status = function (code) { this.statusCode = code; return this; };
  response.set = function (headers) { this.headers = headers; return this; };
  const finished = new Promise((resolve, reject) => {
    response.once("finish", resolve);
    response.once("error", reject);
  });
  const cookie = signPrivateMediaSessionToken({
    sub: principal.id, role: principal.role, sessionAudience: principal.sessionAudience, authVersion: principal.authVersion
  }, 600, privateConfig);
  controller.download({
    params: { token }, headers: {},
    cookies: { [privateMediaSessionCookieName(principal.sessionAudience)]: cookie }
  }, response, (error) => { if (error) response.destroy(error); });
  await finished;
  return response;
}

test("private-media authorization rechecks customer ownership and refuses cross-account access", async () => {
  const accessChecks = [];
  const service = { async getPrivateMedia() { return { body: Readable.from("ok"), contentType: "image/webp", contentLength: 2, statusCode: 200 }; } };
  const repository = { async getPrivateMediaAccessState(query) {
    accessChecks.push(query);
    return { authVersion: 0, role: "CUSTOMER", status: "active", permissions: [], resourceAllowed: query.id === "42" };
  } };
  const controller = new PrivateMediaController(service, repository, privateConfig);
  const uploader = new UploadService({ config: privateConfig });
  const token = uploader.createPrivateMediaUrl("private/reviews/42/11111111-1111-4111-8111-111111111111.webp", { principal: customerA }).split("/").at(-1);

  const allowed = await invokeController(controller, token, customerA);
  assert.equal(allowed.statusCode, 200);
  assert.equal(accessChecks.length, 1);
  assert.equal(accessChecks[0].category, "reviews");
  assert.equal(accessChecks[0].key, "private/reviews/42/11111111-1111-4111-8111-111111111111.webp");

  const foreignToken = uploader.createPrivateMediaUrl("private/reviews/43/22222222-2222-4222-8222-222222222222.webp", { principal: customerA }).split("/").at(-1);
  repository.getPrivateMediaAccessState = async (query) => ({ authVersion: 0, role: "CUSTOMER", status: "active", permissions: [], resourceAllowed: false });
  await assert.rejects(invokeController(controller, foreignToken, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
});

test("private-media access immediately honors revoked Staff permissions and changed Shipper assignments", async () => {
  const service = { async getPrivateMedia() { return { body: Readable.from("ok"), contentType: "image/webp", contentLength: 2, statusCode: 200 }; } };
  let staffPermissions = ["support:view"];
  let shipperStillAssigned = true;
  const repository = { async getPrivateMediaAccessState({ role }) {
    if (role === "STAFF") return { authVersion: 0, role: "STAFF", status: "active", permissions: staffPermissions, resourceAllowed: true };
    return { authVersion: 0, role: "SHIPPER", status: "active", permissions: [], resourceAllowed: shipperStillAssigned };
  } };
  const controller = new PrivateMediaController(service, repository, privateConfig);
  const uploader = new UploadService({ config: privateConfig });
  const staffToken = uploader.createPrivateMediaUrl("private/support/42/33333333-3333-4333-8333-333333333333.webp", { principal: { id: "12", role: "STAFF", sessionAudience: "admin", authVersion: 0 } }).split("/").at(-1);
  assert.equal((await invokeController(controller, staffToken, { id: "12", role: "STAFF", sessionAudience: "admin", authVersion: 0 })).statusCode, 200);
  staffPermissions = [];
  await assert.rejects(invokeController(controller, staffToken, { id: "12", role: "STAFF", sessionAudience: "admin", authVersion: 0 }), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");

  const shipperToken = uploader.createPrivateMediaUrl("private/shipping/7/44444444-4444-4444-8444-444444444444.webp", { principal: shipper }).split("/").at(-1);
  assert.equal((await invokeController(controller, shipperToken, shipper)).statusCode, 200);
  shipperStillAssigned = false;
  await assert.rejects(invokeController(controller, shipperToken, shipper), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
});

test("private-media role and namespace checks prevent Shipper and Customer cross-category access", async () => {
  let storageReads = 0;
  const service = { async getPrivateMedia() { storageReads += 1; return { body: Readable.from("ok"), contentType: "image/webp", contentLength: 2, statusCode: 200 }; } };
  const repository = { async getPrivateMediaAccessState(query) { return { authVersion: 0, role: query.role, status: "active", permissions: ["review:manage", "shipping:view"], resourceAllowed: false }; } };
  const controller = new PrivateMediaController(service, repository, privateConfig);
  const uploader = new UploadService({ config: privateConfig });
  const reviewToken = uploader.createPrivateMediaUrl("private/reviews/42/55555555-5555-4555-8555-555555555555.webp", { principal: shipper }).split("/").at(-1);
  await assert.rejects(invokeController(controller, reviewToken, shipper), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  const unrelatedSupport = uploader.createPrivateMediaUrl("private/support/99/66666666-6666-4666-8666-666666666666.webp", { principal: customerA }).split("/").at(-1);
  await assert.rejects(invokeController(controller, unrelatedSupport, customerA), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  assert.equal(storageReads, 0);
});

test("Admin and Staff private-media access follows current role permissions for each namespace", async () => {
  const staff = { id: "12", role: "STAFF", sessionAudience: "admin", authVersion: 0 };
  const service = { async getPrivateMedia() { return { body: Readable.from("ok"), contentType: "image/webp", contentLength: 2, statusCode: 200 }; } };
  let currentPermissions = [];
  const repository = { async getPrivateMediaAccessState(query) {
    return { authVersion: 0, role: query.role, status: "active", permissions: currentPermissions, resourceAllowed: false };
  } };
  const controller = new PrivateMediaController(service, repository, privateConfig);
  const uploader = new UploadService({ config: privateConfig });
  const staffCases = [
    ["reviews", "review:manage", "private/reviews/11/11111111-1111-4111-8111-111111111111.webp"],
    ["support", "support:view", "private/support/11/22222222-2222-4222-8222-222222222222.webp"],
    ["returns", "returns:view", "private/returns/11/33333333-3333-4333-8333-333333333333.webp"],
    ["shipping", "shipping:view", "private/shipping/11/44444444-4444-4444-8444-444444444444.webp"]
  ];
  for (const [category, permission, key] of staffCases) {
    const token = uploader.createPrivateMediaUrl(key, { principal: staff }).split("/").at(-1);
    currentPermissions = [permission];
    assert.equal((await invokeController(controller, token, staff)).statusCode, 200, `${category} with current permission`);
    currentPermissions = [];
    await assert.rejects(invokeController(controller, token, staff), (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED");
  }

  const adminKey = "private/reviews/11/55555555-5555-4555-8555-555555555555.webp";
  const adminToken = uploader.createPrivateMediaUrl(adminKey, { principal: admin }).split("/").at(-1);
  assert.equal((await invokeController(controller, adminToken, admin)).statusCode, 200);
});

test("private-media authorization uses one current database query with indexed ownership and assignment relations", async () => {
  const calls = [];
  const fakeClient = { getPool: () => ({ execute: async (...args) => { calls.push(args); return [[{
    auth_version: 3, role: "SHIPPER", status: "active", permissions: "[]", resource_allowed: 1
  }], []]; } }) };
  const repository = new AuthRepository(fakeClient);
  const state = await repository.getPrivateMediaAccessState({
    id: "7", role: "SHIPPER", category: "shipping",
    key: "private/shipping/7/77777777-7777-4777-8777-777777777777.webp",
    mediaRef: "private-media://private/shipping/7/77777777-7777-4777-8777-777777777777.webp",
    legacyUrl: null
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /permissions/);
  assert.match(calls[0][0], /shipper_id = \?/);
  assert.match(calls[0][0], /shipment_events/);
  assert.equal(state.authVersion, 3);
  assert.deepEqual(state.permissions, []);
  assert.equal(state.resourceAllowed, true);
});

test("private-media relationship queries cover every Customer and current Shipper resource family", async () => {
  const executions = [];
  const fakeClient = { getPool: () => ({ execute: async (sql, params) => {
    executions.push({ sql, params });
    return [[{ auth_version: 0, role: "CUSTOMER", status: "active", permissions: "[]", resource_allowed: 1 }], []];
  } }) };
  const repository = new AuthRepository(fakeClient);
  const matrix = [
    ["CUSTOMER", "reviews", /product_review_media[\s\S]*product_reviews[\s\S]*customer_id/],
    ["CUSTOMER", "support", /support_messages[\s\S]*support_tickets[\s\S]*customer_id/],
    ["CUSTOMER", "returns", /return_request_media[\s\S]*return_refunds[\s\S]*return_logistics_tasks[\s\S]*return_logistics_events[\s\S]*customer_id/],
    ["CUSTOMER", "shipping", /shipments[\s\S]*shipment_events[\s\S]*orders[\s\S]*customer_id/],
    ["SHIPPER", "returns", /return_logistics_tasks[\s\S]*return_logistics_events[\s\S]*shipper_id/],
    ["SHIPPER", "shipping", /shipments[\s\S]*shipment_events[\s\S]*shipper_id/]
  ];
  for (const [role, category] of matrix) {
    const before = executions.length;
    await repository.getPrivateMediaAccessState({
      id: "42", role, category, key: `private/${category}/42/88888888-8888-4888-8888-888888888888.webp`,
      mediaRef: `private-media://private/${category}/42/88888888-8888-4888-8888-888888888888.webp`,
      legacyUrl: "https://cdn.example.invalid/products/legacy.webp"
    });
    assert.equal(executions.length, before + 1);
    assert.match(executions.at(-1).sql, matrix[matrix.findIndex((item) => item[0] === role && item[1] === category)][2]);
  }
});

test("private media session cookie is host-only, HttpOnly, short-lived, and cleared by audience", () => {
  const cookies = [];
  const response = { cookie: (...args) => cookies.push(args), clearCookie: (...args) => cookies.push(args) };
  setPrivateMediaSessionCookie(response, customerA, { ...privateConfig, isProduction: true });
  assert.equal(cookies[0][0], privateMediaSessionCookieName("customer"));
  assert.equal(cookies[0][2].httpOnly, true);
  assert.equal(cookies[0][2].secure, true);
  assert.equal(cookies[0][2].sameSite, "strict");
  assert.equal(cookies[0][2].domain, undefined);
  assert.equal(cookies[0][2].path, "/api/v1/media/private");
  assert.equal(cookies[0][2].maxAge, 600000);
});

test("private media capability paths are redacted from request access logs", () => {
  const safe = safeRequestPath({ path: "/api/v1/media/private/opaque-secret-capability" });
  assert.equal(safe, "/api/v1/media/private/[REDACTED]");
  assert.doesNotMatch(safe, /opaque-secret-capability/);
});
