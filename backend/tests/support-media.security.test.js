import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSupportMedia, SupportService } from "../services/support.service.js";

const ownMedia = { type: "image", objectKey: "private/support/17/11111111-1111-4111-8111-111111111111.webp", url: "https://untrusted.example/ignored.webp", sizeBytes: 100 };

test("support attachments accept only the authenticated customer's private upload prefix", () => {
  const [normalized] = normalizeSupportMedia([ownMedia], 17);
  assert.equal(normalized.url, `private-media://${ownMedia.objectKey}`);
  assert.equal(normalized.objectKey, ownMedia.objectKey);
  assert.throws(() => normalizeSupportMedia([ownMedia], 18), (error) => error.code === "SUPPORT_INVALID_REQUEST");
  assert.throws(() => normalizeSupportMedia([ownMedia], null), (error) => error.code === "SUPPORT_INVALID_REQUEST");
});

test("support attachments cannot attach legacy public URLs or a different media namespace", () => {
  assert.throws(() => normalizeSupportMedia([{ ...ownMedia, objectKey: "products/support/17/photo.webp" }], 17), (error) => error.code === "SUPPORT_INVALID_REQUEST");
  assert.throws(() => normalizeSupportMedia([{ ...ownMedia, objectKey: "private/returns/17/11111111-1111-4111-8111-111111111111.webp" }], 17), (error) => error.code === "SUPPORT_INVALID_REQUEST");
});

test("support message persistence checks the private write gate before storing a private-media reference", async () => {
  let sqlCalls = 0;
  const service = new SupportService({}, {
    ensurePrivateStorageConfigured() {
      throw Object.assign(new Error("private media writes disabled"), { statusCode: 503, code: "PRIVATE_MEDIA_WRITES_DISABLED" });
    }
  });
  const connection = { async execute() { sqlCalls += 1; return [{ affectedRows: 1 }]; } };

  await assert.rejects(
    service.insertMessage(10, { id: 17 }, "CUSTOMER", "Synthetic message", normalizeSupportMedia([ownMedia], 17), connection),
    (error) => error.statusCode === 503 && error.code === "PRIVATE_MEDIA_WRITES_DISABLED"
  );
  assert.equal(sqlCalls, 0);
});
