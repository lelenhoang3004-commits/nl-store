import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";
import { appConfig } from "../config/app.config.js";
import { UserService } from "../services/user.service.js";
import { hashPassword } from "../utils/password.util.js";
import { validateRegisterRequest } from "../validators/auth.validator.js";

function registrationHarness({ existingUser = null } = {}) {
  let saved;
  const userRepository = {
    async findByEmail(email) { return existingUser?.email === email ? existingUser : null; },
    async findByPhone() { return null; },
    async create(payload) {
      saved = payload;
      return { toJSON: () => ({ id: 17, ...payload, passwordHash: undefined }) };
    }
  };
  const userService = new UserService(userRepository, {});
  const authRepository = {
    async findByEmail(email) { return existingUser?.email === email ? existingUser : null; }
  };
  const service = new AuthService(authRepository, userService, { async notifyAdmin() {} }, async () => {}, {});
  return { service, userService, getSaved: () => saved };
}

const validRegistration = {
  email: "qa-customer@example.test",
  fullName: "QA Customer",
  phone: "0901234567",
  password: "NandL-QA-2026!"
};

test("public registration creates an active Customer with backend-owned permissions", async () => {
  const harness = registrationHarness();
  const { user } = await harness.service.register({
    ...validRegistration,
    role: "ADMIN",
    permissions: ["users.manage"],
    status: "locked"
  });

  assert.equal(user.role, "CUSTOMER");
  assert.deepEqual(user.permissions, []);
  assert.equal(user.status, "active");
  assert.equal(harness.getSaved().role, "CUSTOMER");
  assert.deepEqual(harness.getSaved().permissions, []);
  assert.equal(harness.getSaved().status, "active");
});

test("duplicate email is rejected before user creation", async () => {
  const harness = registrationHarness({ existingUser: { id: 4, email: validRegistration.email } });
  await assert.rejects(harness.service.register(validRegistration), (error) => {
    assert.equal(error.statusCode, 409);
    assert.equal(error.code, "USER_EMAIL_EXISTS");
    return true;
  });
  assert.equal(harness.getSaved(), undefined);
});

test("direct user creation cannot grant Admin, Shipper, permissions, or status to a public actor", async () => {
  const harness = registrationHarness();
  await assert.rejects(
    harness.userService.createUser({ ...validRegistration, role: "ADMIN" }),
    (error) => error.statusCode === 403 && error.code === "RBAC_ADMIN_REQUIRED"
  );
  await assert.rejects(
    harness.userService.createUser({ ...validRegistration, role: "SHIPPER" }),
    (error) => error.statusCode === 422 && error.code === "USER_ROLE_CREATION_NOT_SUPPORTED"
  );
  await assert.rejects(
    harness.userService.createUser({ ...validRegistration, role: "CUSTOMER", permissions: ["users.manage"] }),
    (error) => error.statusCode === 403 && error.code === "RBAC_ADMIN_REQUIRED"
  );
  await assert.rejects(
    harness.userService.createUser({ ...validRegistration, role: "CUSTOMER", status: "active" }),
    (error) => error.statusCode === 403 && error.code === "RBAC_ADMIN_REQUIRED"
  );
  assert.equal(harness.getSaved(), undefined);
});

test("registration validator rejects malformed signup data before service execution", () => {
  const result = validateRegisterRequest({ body: {
    ...validRegistration,
    email: "not-an-email",
    phone: "12",
    password: "weak",
    confirmPassword: "different",
    acceptTerms: true,
    address: "QA address"
  } });

  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((error) => error.field === "email"));
  assert.ok(result.errors.some((error) => error.field === "phone"));
  assert.ok(result.errors.some((error) => error.field === "password"));
  assert.ok(result.errors.some((error) => error.field === "confirmPassword"));
});

test("valid phone OTP is consumed once and creates only a Customer account", async () => {
  const calls = [];
  const service = new AuthService({
    async getLatestOtp() { return { id: 5, otp_hash: await hashPassword("123456"), expires_at: new Date(Date.now() + 60_000), attempts: 0 }; },
    async findByPhone() { return null; },
    async consumeOtp(id) { calls.push(["consume", id]); },
    async createPhoneUser(phone, passwordHash) {
      calls.push(["create", phone, Boolean(passwordHash)]);
      return { id: 18, role: "CUSTOMER" };
    }
  }, {}, {}, async () => {}, {});
  service.issueTokenPair = async (user) => ({ user });

  const result = await service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" });

  assert.equal(result.user.role, "CUSTOMER");
  assert.deepEqual(calls, [["consume", 5], ["create", "0901234567", true]]);
});

test("invalid phone OTP increments attempts without consuming the OTP or creating a user", async () => {
  const calls = [];
  const service = new AuthService({
    async getLatestOtp() { return { id: 6, otp_hash: await hashPassword("123456"), expires_at: new Date(Date.now() + 60_000), attempts: 0 }; },
    async incrementOtpAttempts(id) { calls.push(["attempt", id]); },
    async findByPhone() { return null; },
    async consumeOtp() { calls.push(["consume"]); },
    async createPhoneUser() { calls.push(["create"]); }
  }, {}, {}, async () => {}, {});

  await assert.rejects(service.verifyPhoneOtp({ phone: "0901234567", otp: "000000" }), (error) => error.code === "OTP_INVALID");
  assert.deepEqual(calls, [["attempt", 6]]);
});

test("phone OTP resend observes the cooldown and stores only a hashed, expiring code", async () => {
  const saves = [];
  const state = { latest: { id: 4, seconds_since_created: 0 } };
  const service = new AuthService({
    async getLatestOtp() { return state.latest; },
    async saveOtp(phone, hash, expiresAt) {
      saves.push({ phone, hash, expiresAt });
      state.latest = { id: 5, seconds_since_created: 0 };
    },
    async findByPhone() { return null; }
  }, {}, {}, async () => {}, {});

  await assert.rejects(service.sendPhoneOtp("0901234567"), (error) => error.code === "OTP_RESEND_COOLDOWN");
  assert.equal(saves.length, 0);

  state.latest.seconds_since_created = appConfig.otpResendCooldownSeconds;
  const before = Date.now();
  const result = await service.sendPhoneOtp("0901234567");
  assert.equal(saves.length, 1);
  assert.match(saves[0].hash, /^\$2[aby]\$/);
  assert.ok(saves[0].expiresAt.getTime() > before);
  assert.ok(saves[0].expiresAt.getTime() <= before + appConfig.otpExpiresInSeconds * 1000 + 1000);
  assert.equal("otp" in result, false);

  await assert.rejects(service.sendPhoneOtp("0901234567"), (error) => error.code === "OTP_RESEND_COOLDOWN");
  assert.equal(saves.length, 1);
});

test("expired phone OTP cannot create or update an account", async () => {
  const calls = [];
  const service = new AuthService({
    async getLatestOtp() { return { id: 8, otp_hash: await hashPassword("123456"), expires_at: new Date(Date.now() - 1000), attempts: 0 }; },
    async consumeOtp() { calls.push("consume"); },
    async createPhoneUser() { calls.push("create"); }
  }, {}, {}, async () => {}, {});

  await assert.rejects(service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }), (error) => error.code === "OTP_EXPIRED");
  assert.deepEqual(calls, []);
});

test("a consumed phone OTP cannot be replayed", async () => {
  let consumedAt = null;
  const calls = [];
  const service = new AuthService({
    async getLatestOtp() { return { id: 9, otp_hash: await hashPassword("123456"), expires_at: new Date(Date.now() + 60_000), consumed_at: consumedAt, attempts: 0 }; },
    async consumeOtp(id) { calls.push(["consume", id]); consumedAt = new Date(); },
    async findByPhone() { return null; },
    async createPhoneUser(phone) { calls.push(["create", phone]); return { id: 19, role: "CUSTOMER" }; }
  }, {}, {}, async () => {}, {});
  service.issueTokenPair = async (user) => ({ user });

  await service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" });
  await assert.rejects(service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }), (error) => error.code === "OTP_EXPIRED");
  assert.deepEqual(calls, [["consume", 9], ["create", "0901234567"]]);
});
