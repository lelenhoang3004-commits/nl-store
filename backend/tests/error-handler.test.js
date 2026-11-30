import test from "node:test";
import assert from "node:assert/strict";
import { errorHandler } from "../middleware/error-handler.middleware.js";

test("malformed JSON request bodies return a client error", () => {
  const response = {
    statusCode: 0,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };

  errorHandler({ type: "entity.parse.failed", message: "Unexpected token" }, {
    method: "POST", originalUrl: "/api/v1/auth/login"
  }, response, assert.fail);

  assert.equal(response.statusCode, 400);
  assert.equal(response.payload.error.code, "INVALID_JSON");
});

test("missing static files return a safe 404 instead of an internal server error", () => {
  const response = {
    statusCode: 0,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };

  errorHandler({
    status: 404,
    statusCode: 404,
    code: "ENOENT",
    message: "ENOENT: no such file or directory, open '/srv/backend/uploads/missing.png'"
  }, {
    method: "GET", originalUrl: "/uploads/missing.png"
  }, response, assert.fail);

  assert.equal(response.statusCode, 404);
  assert.equal(response.payload.error.code, "RESOURCE_NOT_FOUND");
  assert.equal(response.payload.message, "Requested resource was not found.");
  assert.doesNotMatch(response.payload.message, /srv\/backend|missing\.png/);
});
