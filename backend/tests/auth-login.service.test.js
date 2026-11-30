import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../services/auth.service.js";
import { hashPassword } from "../utils/password.util.js";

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
      async saveRefreshToken() { storedRefreshToken = true; },
      async revokeRefreshToken(id) { assert.equal(String(id), String(user.id)); revoked = true; }
    };
    const service = new AuthService(repository, {}, {}, async () => {});
    const result = await service.login({ email: "qa@example.test", password: "QA-Login-Password-123!" });

    assert.equal(result.user.role, role);
    assert.ok(result.accessToken);
    assert.ok(result.refreshToken);
    assert.equal(storedRefreshToken, true);
    await service.logout(result.refreshToken);
    assert.equal(revoked, true);
  });
}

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
