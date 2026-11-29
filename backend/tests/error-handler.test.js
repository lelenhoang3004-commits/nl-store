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
