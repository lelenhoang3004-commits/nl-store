import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";
import { appConfig } from "../config/app.config.js";
import { createRefreshCookieOptions } from "../utils/token.util.js";
import { parseDurationToMs } from "../utils/duration.util.js";
import { hashPassword } from "../utils/password.util.js";
import { signRefreshToken } from "../utils/jwt.util.js";

for (const role of ["CUSTOMER", "ADMIN"]) {
  test(`${role.toLowerCase()} login accepts a valid password and logout revokes its refresh token`, async () => {
    const passwordHash = await hashPassword("QA-Login-Password-123!");
    let storedRefreshToken = false;
    let revoked = false;
    const user = {
      id: role === "ADMIN" ? 2 : 42,
      role,
      permissions: [],
      status: "active",
      passwordHash: true,
      password_hash: passwordHash,
      isActive: () => true,
      toSafeJSON() { return { id: this.id, role: this.role }; }
    };
    const repository = {
      async findByLogin() { return user; },
      async findById(id) { assert.equal(String(id), String(user.id)); return user; },
      async saveRefreshToken() { storedRefreshToken = true; return true; },
      async revokeRefreshToken(id) { assert.equal(String(id), String(user.id)); revoked = true; }
    };
    const service = new AuthService(repository, {}, {}, async () => {});
    const result = await service.login({ email: "qa@example.test", password: "QA-Login-Password-123!" }, role === "ADMIN" ? "admin" : "customer");

    assert.equal(result.user.role, role);
    assert.ok(result.accessToken);
    assert.ok(result.refreshToken);
    assert.equal(storedRefreshToken, true);
    await service.logout(result.refreshToken, role === "ADMIN" ? "admin" : "customer");
    assert.equal(revoked, true);
  });
}

test("customer and admin refresh sessions last at least 30 days, with 90 days for remembered sessions", () => {
  const normalLifetime = parseDurationToMs(appConfig.jwtRefreshExpiresIn, 0);
  const rememberedLifetime = parseDurationToMs(appConfig.jwtRememberRefreshExpiresIn, 0);

  assert.ok(normalLifetime >= 30 * 24 * 60 * 60 * 1000);
  assert.ok(rememberedLifetime >= 90 * 24 * 60 * 60 * 1000);
  assert.equal(createRefreshCookieOptions(false).maxAge, normalLifetime);
  assert.equal(createRefreshCookieOptions(true).maxAge, rememberedLifetime);
});

test("login rejects an incorrect password with a generic credentials error", async () => {
  const user = {
    id: 42,
    role: "CUSTOMER",
    permissions: [],
    passwordHash: true,
    password_hash: await hashPassword("Correct-Password-123!"),
    isActive: () => true
  };
  const service = new AuthService({ async findByLogin() { return user; } }, {}, {}, async () => {});

  await assert.rejects(service.login({ email: "qa@example.test", password: "wrong" }), (error) => error.code === "INVALID_CREDENTIALS");
});

test("customer can still log in with phone number and password while phone OTP is unavailable", async () => {
  const password = "QA-Phone-Password-123!";
  const passwordHash = await hashPassword(password);
  const user = {
    id: 43,
    role: "CUSTOMER",
    permissions: [],
    status: "active",
    passwordHash: true,
    password_hash: passwordHash,
    isActive: () => true,
    toSafeJSON() { return { id: this.id, role: this.role }; }
  };
  let lookedUpIdentifier = null;
  const service = new AuthService({
    async findByLogin(identifier) { lookedUpIdentifier = identifier; return user; },
    async saveRefreshToken() { return true; }
  }, {}, {}, async () => {});

  const result = await service.login({ identifier: "0901234567", password }, "customer");
  assert.equal(lookedUpIdentifier, "0901234567");
  assert.equal(result.user.role, "CUSTOMER");
  assert.ok(result.accessToken);
});

test("login rejects cross-portal roles before issuing a session", async () => {
  const passwordHash = await hashPassword("QA-Login-Password-123!");
  const user = { id: 2, role: "ADMIN", permissions: [], status: "active", passwordHash: true, password_hash: passwordHash, isActive: () => true };
  const service = new AuthService({ async findByLogin() { return user; } }, {}, {}, async () => {});
  await assert.rejects(service.login({ email: "admin@example.test", password: "QA-Login-Password-123!" }, "customer"), (error) => error.code === "ADMIN_LOGIN_REQUIRED");
  await assert.rejects(service.login({ email: "admin@example.test", password: "QA-Login-Password-123!" }, "shipper"), (error) => error.code === "ADMIN_LOGIN_REQUIRED");
});

for (const [role, wrongAudience, expectedCode] of [
  ["CUSTOMER", "admin", "REFRESH_AUDIENCE_MISMATCH"],
  ["ADMIN", "customer", "REFRESH_AUDIENCE_MISMATCH"]
]) {
  test(`${role.toLowerCase()} refresh tokens cannot cross into the ${wrongAudience} application`, async () => {
    const user = {
      id: role === "ADMIN" ? 2 : 42,
      role,
      permissions: [],
      status: "active",
      refreshTokenHash: null,
      isActive: () => true,
      toSafeJSON() { return { id: this.id, role: this.role }; }
    };
    const refreshToken = signRefreshToken({ sub: String(user.id), remember: false });
    user.refreshTokenHash = await hashPassword(refreshToken);
    let refreshTokenRotated = false;
    const repository = {
      async findById(id) { assert.equal(String(id), String(user.id)); return user; },
      async saveRefreshToken() { refreshTokenRotated = true; return true; }
    };
    const service = new AuthService(repository, {}, {}, async () => {});

    await assert.rejects(service.refresh(refreshToken, wrongAudience), (error) => error.code === expectedCode);
    assert.equal(refreshTokenRotated, false);
  });
}

test("customer logout cannot revoke an admin refresh session during legacy-cookie migration", async () => {
  const user = { id: 2, role: "ADMIN" };
  const refreshToken = signRefreshToken({ sub: String(user.id), remember: false });
  let revoked = false;
  const service = new AuthService({
    async findById() { return user; },
    async revokeRefreshToken() { revoked = true; }
  }, {}, {}, async () => {});

  await service.logout(refreshToken, "customer");
  assert.equal(revoked, false);
});
