import assert from "node:assert/strict";
import test from "node:test";
import { createDeliveryEstimate } from "../utils/shipping-estimate.util.js";

test("delivery estimates use Vietnam dates and skip weekends", () => {
  assert.deepEqual(createDeliveryEstimate({ now: new Date("2026-12-04T18:00:00Z"), days: 2 }), { days: 2, date: "2026-12-08" });
  assert.deepEqual(createDeliveryEstimate({ now: new Date("2026-12-07T02:00:00Z"), days: 4 }), { days: 4, date: "2026-12-11" });
});

test("delivery estimates accept only two, three, or four business days", () => {
  assert.throws(() => createDeliveryEstimate({ days: 1 }), RangeError);
  assert.throws(() => createDeliveryEstimate({ days: 5 }), RangeError);
});
