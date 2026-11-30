import test from "node:test";
import assert from "node:assert/strict";
import { buildOrderTimeline } from "../assets/js/order-timeline.js";

test("processing marks earlier steps complete and later steps upcoming", () => {
  assert.deepEqual(buildOrderTimeline("processing"), [
    { status: "pending", state: "complete" },
    { status: "confirmed", state: "complete" },
    { status: "processing", state: "active" },
    { status: "shipping", state: "upcoming" },
    { status: "completed", state: "upcoming" }
  ]);
});

test("completed marks the final step active", () => {
  const timeline = buildOrderTimeline("completed");
  assert.equal(timeline.at(-1).state, "active");
  assert.ok(timeline.slice(0, -1).every((step) => step.state === "complete"));
});

test("legacy shipped and delivered statuses map to canonical steps", () => {
  assert.equal(buildOrderTimeline("shipped").find((step) => step.state === "active").status, "shipping");
  assert.equal(buildOrderTimeline("delivered").find((step) => step.state === "active").status, "completed");
});

test("cancelled timeline deduplicates reached states and highlights the terminal state", () => {
  assert.deepEqual(buildOrderTimeline("cancelled", [
    { status: "pending" },
    { status: "confirmed" },
    { status: "processing" },
    { status: "processing" },
    { status: "cancelled" }
  ]), [
    { status: "pending", state: "complete" },
    { status: "confirmed", state: "complete" },
    { status: "processing", state: "complete" },
    { status: "cancelled", state: "active", terminal: true }
  ]);
});
