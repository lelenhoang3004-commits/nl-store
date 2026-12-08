import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";

function createHarness({ user = null, latest = null, sendEmail = async () => {} } = {}) {
  const state = { latest, savedTokens: 0, attempts: 0, consumed: 0, updatedPassword: false, emails: [] };
  const repository = {
    async findByEmail() { return user; },
    async getLatestPasswordResetToken() { return state.latest; },
    async savePasswordResetToken(userId, codeHash, expiresAt) {
      state.savedTokens += 1;
      state.latest = { id: 7, user_id: userId, code_hash: codeHash, expires_at: expiresAt, used_at: null, attempts: 0, seconds_since_created: 0 };
      return 7;
    },
    async incrementPasswordResetAttempts() { state.attempts += 1; },
    async consumePasswordResetToken() { state.consumed += 1; state.latest.used_at = new Date(); },
    async updatePasswordHash() { state.updatedPassword = true; return user; }
  };
  const mailSender = async (message) => {
    assert.ok(state.savedTokens > 0, "persist the hashed OTP before attempting delivery");
    state.emails.push(message);
    await sendEmail(message);
  };
  return { service: new AuthService(repository, {}, {}, mailSender), state };
}

const activeUser = (role = "CUSTOMER") => ({ id: 42, email: "qa@example.test", role, isActive: () => true });

test("password reset returns the same generic response for an unknown email", async () => {
  const { service, state } = createHarness();
  const result = await service.forgotPassword({ email: "nobody@example.test" });
  assert.equal(result.message, "Nếu email hợp lệ, mã xác thực đã được gửi.");
  assert.equal(state.emails.length, 0);
  assert.equal(state.savedTokens, 0);
});

test("password reset cooldown does not reveal whether an email belongs to an account", async () => {
  const { service, state } = createHarness({
    user: activeUser(),
    latest: { id: 1, used_at: null, seconds_since_created: 0 }
  });
  const result = await service.forgotPassword({ email: "qa@example.test" });
  assert.equal(result.message, "Nếu email hợp lệ, mã xác thực đã được gửi.");
  assert.equal(state.emails.length, 0);
  assert.equal(state.savedTokens, 0);
});

test("email provider failures return the generic response and invalidate the undelivered token", async () => {
  const { service, state } = createHarness({
    user: activeUser(),
    sendEmail: async () => { throw Object.assign(new Error("provider unavailable"), { code: "BREVO_SEND_FAILED" }); }
  });
  const result = await service.forgotPassword({ email: "qa@example.test" });
  assert.equal(result.message, "Nếu email hợp lệ, mã xác thực đã được gửi.");
  assert.equal(state.savedTokens, 1);
  assert.equal(state.consumed, 1);
});

for (const role of ["CUSTOMER", "ADMIN", "SHIPPER"]) {
  test(`password reset sends a one-time code and updates the ${role.toLowerCase()} password`, async () => {
    const { service, state } = createHarness({ user: activeUser(role) });
    await service.forgotPassword({ email: " QA@example.test " });
    assert.equal(state.savedTokens, 1);
    const code = state.emails[0].text.match(/là (\d{6})\./)?.[1];
    assert.match(code || "", /^\d{6}$/);

    const result = await service.resetPassword({
      email: "qa@example.test", code, password: "New-Strong-Password-123!", confirmPassword: "New-Strong-Password-123!"
    });

    assert.equal(result.message, "Mật khẩu đã được đặt lại thành công.");
    assert.equal(state.consumed, 1);
    assert.equal(state.updatedPassword, true);
  });
}

test("invalid password reset codes increment the attempt counter", async () => {
  const { service, state } = createHarness({
    user: activeUser(),
    latest: { id: 5, code_hash: "$2b$10$invalid", expires_at: new Date(Date.now() + 60_000), used_at: null, attempts: 0 }
  });
  await assert.rejects(service.resetPassword({
    email: "qa@example.test", code: "wrong", password: "New-Strong-Password-123!", confirmPassword: "New-Strong-Password-123!"
  }), (error) => error.code === "PASSWORD_RESET_INVALID");
  assert.equal(state.attempts, 1);
  assert.equal(state.updatedPassword, false);
});
