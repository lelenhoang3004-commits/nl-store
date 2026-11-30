import test from "node:test";
import assert from "node:assert/strict";
import { normalizeApiError } from "../services/api/api-error.js";
import { retryRequest } from "../services/api/retry.service.js";

test("route cancellation is normalized separately from request timeouts", () => {
  const error = new Error("aborted");
  error.name = "AbortError";
  error.code = "NAVIGATION_ABORT";
  error.isCanceled = true;

  const normalized = normalizeApiError(error);
  assert.equal(normalized.code, "NAVIGATION_ABORT");
  assert.equal(normalized.isCanceled, true);
  assert.equal(normalized.isTimeout, false);
});

test("route cancellation is not retried", async () => {
  globalThis.window = { setTimeout: (callback) => { callback(); return 1; } };
  let attempts = 0;

  await assert.rejects(
    retryRequest(async () => {
      attempts += 1;
      const error = new Error("route changed");
      error.code = "NAVIGATION_ABORT";
      error.isCanceled = true;
      throw error;
    }, { attempts: 2, delay: 1 }),
    { code: "NAVIGATION_ABORT" }
  );
  assert.equal(attempts, 1);
  delete globalThis.window;
});
