import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";
import { hashPassword } from "../utils/password.util.js";
import { signRefreshToken } from "../utils/jwt.util.js";

test("a refresh racing with password reset cannot restore the old session", async () => {
  const refreshToken = signRefreshToken({ sub: "42", remember: false, sessionAudience: "customer" });
  const state = { authVersion: 0, refreshTokenHash: await hashPassword(refreshToken), savedHash: null };
  const user = {
    id: 42, role: "CUSTOMER", permissions: [], authVersion: 0,
    get refreshTokenHash() { return state.refreshTokenHash; },
    isActive: () => true,
    toSafeJSON: () => ({ id: 42, role: "CUSTOMER" })
  };
  const repository = {
    async findById() { return user; },
    async saveRefreshToken(_userId, hash, _expiresAt, expectedVersion) {
      // The password reset wins the row update after refresh read the old user version.
      state.authVersion = 1;
      state.refreshTokenHash = null;
      if (expectedVersion !== state.authVersion) return false;
      state.savedHash = hash;
      state.refreshTokenHash = hash;
      return true;
    }
  };
  const service = new AuthService(repository, {}, {}, async () => {});

  await assert.rejects(
    service.refresh(refreshToken, "customer"),
    (error) => error.code === "AUTH_SESSION_CHANGED"
  );
  assert.equal(state.authVersion, 1);
  assert.equal(state.refreshTokenHash, null);
  assert.equal(state.savedHash, null);
});
