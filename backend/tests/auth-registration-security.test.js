import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";
import { UserService } from "../services/user.service.js";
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

function createDisabledPhoneOtpService() {
  const calls = [];
  const repository = new Proxy({}, {
    get(_target, method) {
      return async (...args) => { calls.push({ method, args }); };
    }
  });
  const service = new AuthService(repository, {}, {}, async () => {}, {});
  return { service, calls };
}

test("a valid legacy phone OTP cannot create a Customer session while delivery is unavailable", async () => {
  const { service, calls } = createDisabledPhoneOtpService();
  service.issueTokenPair = async () => { calls.push({ method: "issueTokenPair" }); };

  await assert.rejects(
    service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  assert.deepEqual(calls, []);
});

test("phone OTP verification rejects before querying or mutating state when disabled", async () => {
  const { service, calls } = createDisabledPhoneOtpService();

  await assert.rejects(
    service.verifyPhoneOtp({ phone: "0901234567", otp: "000000" }),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  assert.deepEqual(calls, []);
});

test("phone OTP send fails before reading or storing a code when SMS delivery is unavailable", async () => {
  const calls = [];
  const service = new AuthService({
    async getLatestOtp() { calls.push("read-latest"); return null; },
    async saveOtp() { calls.push("save-otp"); },
    async findByPhone() { calls.push("find-user"); return null; }
  }, {}, {}, async () => {}, {});

  await assert.rejects(
    service.sendPhoneOtp("0901234567"),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  assert.deepEqual(calls, [], "unavailable SMS must not read, create, or store OTP state");
});

test("legacy phone OTP cannot create or update an account while delivery is unavailable", async () => {
  const { service, calls } = createDisabledPhoneOtpService();

  await assert.rejects(
    service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  assert.deepEqual(calls, []);
});

test("replayed phone OTP attempts cannot issue a session while delivery is unavailable", async () => {
  const { service, calls } = createDisabledPhoneOtpService();

  await assert.rejects(
    service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  await assert.rejects(
    service.verifyPhoneOtp({ phone: "0901234567", otp: "123456", password: "NandL-QA-2026!" }),
    (error) => error.statusCode === 503 && error.code === "PHONE_OTP_UNAVAILABLE"
  );
  assert.deepEqual(calls, []);
});
