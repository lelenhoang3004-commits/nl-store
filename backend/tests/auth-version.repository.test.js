import assert from "node:assert/strict";
import test from "node:test";
import { AuthRepository } from "../repositories/auth.repository.js";
import { UserRepository } from "../repositories/user.repository.js";

function createClient({ version = 0 } = {}) {
  const calls = [];
  const client = {
    getPool() {
      return {
        async execute(sql, params = []) {
          calls.push({ sql, params });
          if (/^\s*SELECT\s+auth_version\s+FROM\s+users/i.test(sql)) {
            return [version === null ? [] : [{ auth_version: version }], []];
          }
          if (/^\s*SELECT\s+id, email/i.test(sql)) {
            return [[{ id: 42, email: "qa@example.invalid", role: "CUSTOMER", status: "active", auth_version: version ?? 0, permissions: "[]" }], []];
          }
          return [{ affectedRows: 1 }, []];
        }
      };
    }
  };
  return { client, calls };
}

test("auth repository returns only the indexed account version and maps it into login users", async () => {
  const { client, calls } = createClient({ version: 7 });
  const repository = new AuthRepository(client);

  assert.equal(await repository.getAuthVersion(42), 7);
  const user = await repository.findById(42);
  assert.equal(user.authVersion, 7);
  assert.match(calls[0].sql, /WHERE id = \? AND deleted_at IS NULL LIMIT 1/);
  assert.match(calls[1].sql, /password_hash, auth_version, role/);
  assert.deepEqual(calls[0].params, [42]);
});

test("password reset increments auth version and clears refresh credentials in one account update", async () => {
  const { client, calls } = createClient({ version: 8 });
  const repository = new AuthRepository(client);

  const updated = await repository.updatePasswordHash(42, "new-test-hash");

  assert.equal(updated.authVersion, 8);
  assert.match(calls[0].sql, /auth_version = auth_version \+ 1/);
  assert.match(calls[0].sql, /refresh_token_hash = NULL[\s,]+refresh_token_expires_at = NULL/);
  assert.deepEqual(calls[0].params, ["new-test-hash", 42]);
});

test("refresh-token writes succeed only while the account still has the expected version", async () => {
  let call;
  const repository = new AuthRepository({
    getPool() {
      return {
        async execute(sql, params) {
          call = { sql, params };
          return [{ affectedRows: 0 }, []];
        }
      };
    }
  });

  const saved = await repository.saveRefreshToken(42, "replacement-token-hash", new Date("2026-12-08T00:00:00Z"), 3);
  assert.equal(saved, false);
  assert.match(call.sql, /WHERE id = \? AND deleted_at IS NULL AND auth_version = \?/);
  assert.deepEqual(call.params, ["replacement-token-hash", new Date("2026-12-08T00:00:00Z"), 42, 3]);
});

test("customer/admin password changes increment the account version and clear its refresh token", async () => {
  const calls = [];
  const client = {
    getPool() {
      return {
        async execute(sql, params = []) {
          calls.push({ sql, params });
          if (/^\s*SELECT/i.test(sql)) return [[{ id: 42, role: "CUSTOMER", status: "active", password_hash: "new-test-hash", permissions: "[]" }], []];
          return [{ affectedRows: 1 }, []];
        }
      };
    }
  };
  const repository = new UserRepository(client);

  await repository.updatePasswordHash(42, "new-test-hash");
  await repository.update(42, {
    email: "qa@example.invalid", fullName: "Sample", phone: null, avatarUrl: null,
    role: "CUSTOMER", permissions: [], status: "active", address: null, passwordHash: "admin-set-test-hash"
  });

  assert.match(calls[0].sql, /auth_version = auth_version \+ 1/);
  assert.match(calls[0].sql, /refresh_token_hash = NULL,[\s\r\n]*refresh_token_expires_at = NULL/);
  assert.match(calls[2].sql, /auth_version = auth_version \+ 1/);
  assert.match(calls[2].sql, /refresh_token_hash = NULL/);
  assert.match(calls[2].sql, /refresh_token_expires_at = NULL/);
});
