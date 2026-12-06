import assert from "node:assert/strict";
import test from "node:test";
import { ADMIN_SESSION_DURATION, extendAdminSessionLifetimes, renewAdminSessionAfterRefresh } from "../admin/auth/session-policy.js";

const day = 24 * 60 * 60 * 1000;

test("admin sessions allow a workday of inactivity and longer normal and remembered lifetimes", () => {
  assert.equal(ADMIN_SESSION_DURATION.idle, day);
  assert.equal(ADMIN_SESSION_DURATION.normal, 7 * day);
  assert.equal(ADMIN_SESSION_DURATION.remembered, 30 * day);
});

test("existing admin sessions receive the longer policy without resetting their last activity", () => {
  const now = 10 * day;
  const original = {
    user: { id: 8, role: "ADMIN" },
    remember: false,
    createdAt: now - 2 * day,
    lastActivityAt: now - 2 * 60 * 60 * 1000,
    expiresAt: now - day,
    refreshExpiresAt: now - day,
    idleExpiresAt: now - 90 * 60 * 1000
  };

  const upgraded = extendAdminSessionLifetimes(original, now);

  assert.equal(upgraded.expiresAt, original.createdAt + 7 * day);
  assert.equal(upgraded.refreshExpiresAt, original.createdAt + 7 * day);
  assert.equal(upgraded.idleExpiresAt, original.lastActivityAt + day);
  assert.equal(upgraded.lastActivityAt, original.lastActivityAt);
});

test("successful admin token refresh rolls the absolute session window forward", () => {
  const now = 5 * day;
  const original = { remember: true, idleExpiresAt: now + 1000 };

  const renewed = renewAdminSessionAfterRefresh(original, "new-access-token", now + 15 * 60 * 1000, now);

  assert.equal(renewed.expiresAt, now + 30 * day);
  assert.equal(renewed.refreshExpiresAt, now + 30 * day);
  assert.equal(renewed.idleExpiresAt, original.idleExpiresAt);
});
