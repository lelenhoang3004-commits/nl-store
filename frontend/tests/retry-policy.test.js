import assert from "node:assert/strict";
import test from "node:test";
import { retryOptionsForMethod, retryRequest } from "../admin/services/api/retry.service.js";

test("only GET requests inherit automatic retry policy", () => {
  const policy = { attempts: 1, statuses: [408, 500, 502, 503, 504] };
  assert.deepEqual(retryOptionsForMethod("GET", policy), policy);
  assert.deepEqual(retryOptionsForMethod("POST", policy), { attempts: 0, statuses: [] });
  assert.deepEqual(retryOptionsForMethod("PATCH", policy), { attempts: 0, statuses: [] });
});

test("business authorization and validation errors are never retried", async () => {
  for (const status of [403, 422]) {
    let calls = 0;
    await assert.rejects(retryRequest(async () => {
      calls += 1;
      const error = new Error("request rejected");
      error.status = status;
      throw error;
    }, { attempts: 2, statuses: [403, 422, 500] }));
    assert.equal(calls, 1);
  }
});

test("retry policy never retries a request canceled by navigation", async () => {
  let calls = 0;
  await assert.rejects(retryRequest(async () => {
    calls += 1;
    const error = new Error("canceled");
    error.isCanceled = true;
    throw error;
  }, { attempts: 2 }));
  assert.equal(calls, 1);
});
