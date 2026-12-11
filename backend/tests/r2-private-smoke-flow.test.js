import assert from "node:assert/strict";
import { Readable, PassThrough } from "node:stream";
import test from "node:test";
import sharp from "sharp";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand
} from "@aws-sdk/client-s3";
import { UploadService } from "../services/upload.service.js";
import { signPrivateMediaSessionToken } from "../utils/jwt.util.js";
import { privateMediaSessionCookieName } from "../utils/token.util.js";
import { PrivateMediaController } from "../controllers/private-media.controller.js";
import {
  classifyR2AnonymousResponse,
  cleanupR2SmokeObject,
  readR2AnonymousErrorCode
} from "../scripts/r2-private-smoke-cleanup.js";

const syntheticOwnerId = 9007199254740000;
const config = {
  apiPrefix: "/api/v1",
  env: "development",
  isProduction: false,
  jwtIssuer: "fashion-store-api",
  jwtAudience: "fashion-store-admin",
  publicBackendOrigin: "http://127.0.0.1:5000",
  jwtAccessSecret: "local-r2-smoke-only-secret",
  r2AccessKeyId: "public-test-key",
  r2SecretAccessKey: "public-test-secret",
  r2BucketName: "nl-store-products",
  r2PrivateAccessKeyId: "private-test-key",
  r2PrivateSecretAccessKey: "private-test-secret",
  r2PrivateBucketName: "nl-store-private",
  privateMediaWritesEnabled: true,
  r2Endpoint: "https://r2.example.invalid",
  r2PublicUrl: "https://cdn.example.invalid",
  r2Region: "auto",
  r2Folder: "products"
};

function missingObject(name = "NoSuchKey", status = 404) {
  return Object.assign(new Error("mock storage error"), { name, $metadata: { httpStatusCode: status } });
}

async function invokeDownload(controller, token, cookies = {}) {
  const response = new PassThrough();
  const chunks = [];
  response.headers = {};
  response.status = function (status) { this.statusCode = status; return this; };
  response.set = function (headers) { Object.assign(this.headers, headers); return this; };
  response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));

  let resolveFinish;
  let rejectFinish;
  const finished = new Promise((resolve, reject) => { resolveFinish = resolve; rejectFinish = reject; });
  response.once("finish", resolveFinish);
  response.once("error", rejectFinish);
  controller.download({ params: { token }, headers: {}, cookies }, response, rejectFinish);
  await finished;
  return { response, body: Buffer.concat(chunks) };
}

async function makeStore() {
  const objects = new Map();
  const client = {
    async send(command) {
      const { Bucket, Key } = command.input;
      if (Bucket !== config.r2PrivateBucketName) throw new Error("unexpected bucket");

      if (command instanceof PutObjectCommand) {
        objects.set(Key, {
          body: Buffer.from(command.input.Body),
          contentType: command.input.ContentType,
          cacheControl: command.input.CacheControl
        });
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const object = objects.get(Key);
        if (!object) throw missingObject();
        return {
          Body: Readable.from(object.body),
          ContentType: object.contentType,
          ContentLength: object.body.length,
          $metadata: { httpStatusCode: 200 }
        };
      }
      if (command instanceof HeadObjectCommand) {
        const object = objects.get(Key);
        if (!object) throw missingObject();
        return { ContentType: object.contentType, ContentLength: object.body.length, CacheControl: object.cacheControl };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(Key);
        return {};
      }
      throw new Error("unexpected command");
    }
  };
  const service = new UploadService({ config, privateS3Client: client });
  return { client, objects, service };
}

async function makeImage() {
  return sharp({
    create: { width: 12, height: 12, channels: 3, background: { r: 23, g: 74, b: 129 } }
  }).png().toBuffer();
}

const qaPrincipal = { id: String(syntheticOwnerId), role: "CUSTOMER", sessionAudience: "customer", authVersion: 0 };
const qaCookies = {
  [privateMediaSessionCookieName("customer")]: signPrivateMediaSessionToken({
    sub: qaPrincipal.id, role: qaPrincipal.role, sessionAudience: qaPrincipal.sessionAudience, authVersion: qaPrincipal.authVersion
  }, 600, config)
};

test("R2 private smoke completes upload, capability download, delete, and absent-object verification", async () => {
  const { client, objects, service } = await makeStore();
  const payload = await service.createSupportMediaPayload({
    originalname: "qa-smoke.png",
    mimetype: "image/png",
    buffer: await makeImage(),
    size: 100
  }, syntheticOwnerId, qaPrincipal);
  assert.match(payload.objectKey, /^private\/support\/9007199254740000\/\d+-[A-Za-z0-9-]+\.webp$/);
  assert.equal(objects.size, 1);

  const token = payload.previewUrl.split("/").at(-1);
  const controller = new PrivateMediaController(service, { async getPrivateMediaAccessState(query) { return String(query.id) === qaPrincipal.id ? { authVersion: 0, role: "CUSTOMER", status: "active", permissions: [], resourceAllowed: true } : null; } }, config);
  const { response, body } = await invokeDownload(controller, token, qaCookies);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["Content-Type"], "image/webp");
  assert.equal(response.headers["Cache-Control"], "private, no-store, max-age=0");
  assert.equal(response.headers["CDN-Cache-Control"], "no-store");
  assert.equal(response.headers["Surrogate-Control"], "no-store");
  assert.equal(body.length, objects.get(payload.objectKey).body.length);
  assert.deepEqual(body, objects.get(payload.objectKey).body);

  const cleanup = await cleanupR2SmokeObject({
    client,
    bucket: config.r2PrivateBucketName,
    key: payload.objectKey,
    DeleteObjectCommand,
    HeadObjectCommand
  });
  assert.deepEqual(cleanup, { deleteAccepted: true, deleteError: null, verified: true, verifyError: null });
  assert.equal(objects.has(payload.objectKey), false);
});

test("cleanup still runs after a capability failure and retains the primary validation failure", async () => {
  const { client, objects, service } = await makeStore();
  const payload = await service.createSupportMediaPayload({
    originalname: "qa-smoke.png",
    mimetype: "image/png",
    buffer: await makeImage(),
    size: 100
  }, syntheticOwnerId, qaPrincipal);
  const invalidToken = payload.previewUrl.split("/").at(-1) + "x";
  let cleanup;

  try {
    await assert.rejects(
      invokeDownload(new PrivateMediaController(service, { async getPrivateMediaAccessState() { return { authVersion: 0, role: "CUSTOMER", status: "active", permissions: [], resourceAllowed: true }; } }, config), invalidToken, qaCookies),
      (error) => error.code === "PRIVATE_MEDIA_ACCESS_DENIED"
    );
  } finally {
    cleanup = await cleanupR2SmokeObject({
      client,
      bucket: config.r2PrivateBucketName,
      key: payload.objectKey,
      DeleteObjectCommand,
      HeadObjectCommand
    });
  }

  assert.deepEqual(cleanup, { deleteAccepted: true, deleteError: null, verified: true, verifyError: null });
  assert.equal(objects.has(payload.objectKey), false);
});

test("cleanup does not treat a missing bucket 404 as proof that the object is absent", async () => {
  const client = { send: async (command) => {
    if (command instanceof DeleteObjectCommand) return {};
    if (command instanceof HeadObjectCommand) throw missingObject("NoSuchBucket", 404);
    throw new Error("unexpected command");
  } };
  const cleanup = await cleanupR2SmokeObject({
    client,
    bucket: config.r2PrivateBucketName,
    key: "private/support/9007199254740000/qa-smoke-test.webp",
    DeleteObjectCommand,
    HeadObjectCommand
  });
  assert.deepEqual(cleanup, {
    deleteAccepted: true,
    deleteError: null,
    verified: false,
    verifyError: "NoSuchBucket HTTP_404"
  });
});

test("cleanup reports a delete failure and verifies the object remains", async () => {
  const client = { send: async (command) => {
    if (command instanceof DeleteObjectCommand) throw missingObject("AccessDenied", 403);
    if (command instanceof HeadObjectCommand) return { ContentLength: 62 };
    throw new Error("unexpected command");
  } };
  const cleanup = await cleanupR2SmokeObject({
    client,
    bucket: config.r2PrivateBucketName,
    key: "private/support/9007199254740000/qa-smoke-test.webp",
    DeleteObjectCommand,
    HeadObjectCommand
  });
  assert.deepEqual(cleanup, {
    deleteAccepted: false,
    deleteError: "AccessDenied HTTP_403",
    verified: false,
    verifyError: "OBJECT_STILL_PRESENT"
  });
});

test("cleanup confirms only an object-level 404, not an unrelated storage failure", async () => {
  const client = { send: async (command) => {
    if (command instanceof DeleteObjectCommand) return {};
    if (command instanceof HeadObjectCommand) throw missingObject("NoSuchKey", 404);
    throw new Error("unexpected command");
  } };
  const cleanup = await cleanupR2SmokeObject({
    client,
    bucket: config.r2PrivateBucketName,
    key: "private/support/9007199254740000/qa-smoke-test.webp",
    DeleteObjectCommand,
    HeadObjectCommand
  });
  assert.deepEqual(cleanup, { deleteAccepted: true, deleteError: null, verified: true, verifyError: null });
});

test("anonymous R2 probe parses only the S3 error code and never treats HTTP 400 as denial proof", async () => {
  const response = new Response("<Error><Code>InvalidArgument</Code><Message>not logged</Message></Error>", {
    status: 400,
    headers: { "content-type": "application/xml" }
  });
  const code = await readR2AnonymousErrorCode(response);
  assert.equal(code, "InvalidArgument");
  assert.equal(classifyR2AnonymousResponse(400, code), "UNVERIFIED");
  assert.equal(classifyR2AnonymousResponse(401, "Unauthorized"), "AUTH_DENIED");
  assert.equal(classifyR2AnonymousResponse(403, "AccessDenied"), "AUTH_DENIED");
  assert.equal(classifyR2AnonymousResponse(404, "NoSuchKey"), "UNVERIFIED");
  assert.equal(classifyR2AnonymousResponse(200, "unavailable"), "PUBLIC_READ_ALLOWED");

  const htmlResponse = new Response("<html>gateway</html>", { status: 400, headers: { "content-type": "text/html" } });
  assert.equal(await readR2AnonymousErrorCode(htmlResponse), "unavailable");
});
