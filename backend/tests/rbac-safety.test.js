import assert from "node:assert/strict";
import test from "node:test";
import { UserService } from "../services/user.service.js";

function user(id, role = "CUSTOMER", permissions = []) {
  return { id, role, permissions, status: "active", fullName: `User ${id}`, email: `user${id}@example.test`, phone: null, toJSON() { return this; } };
}

function repository(record) {
  return {
    writes: [],
    async findById() { return record; },
    async findByEmail() { return null; },
    async findByPhone() { return null; },
    async update(id, payload) { this.writes.push({ id, payload }); return { ...record, ...payload, toJSON() { return this; } }; },
    async patchFields(id, payload) { this.writes.push({ id, payload }); return { ...record, ...payload, toJSON() { return this; } }; },
    async softDelete() { this.writes.push({ delete: record.id }); return true; }
  };
}

test("legacy user update endpoint rejects role and permission changes from staff", async () => {
  const repo = repository(user(20));
  const service = new UserService(repo);

  await assert.rejects(
    service.updateUser(20, { role: "ADMIN", permissions: ["user:manage"] }, { id: 10, role: "STAFF" }),
    (error) => error.statusCode === 403 && error.code === "RBAC_ADMIN_REQUIRED"
  );
  assert.deepEqual(repo.writes, []);
});

test("staff cannot create a privileged user through the legacy user endpoint", async () => {
  const repo = repository(user(20));
  const service = new UserService(repo);

  await assert.rejects(
    service.createUser({ email: "new@example.test", fullName: "New Staff", password: "password123", role: "STAFF" }, { id: 10, role: "STAFF" }),
    (error) => error.statusCode === 403 && error.code === "RBAC_ADMIN_REQUIRED"
  );
  assert.deepEqual(repo.writes, []);
});

test("staff cannot update or delete an administrator account", async () => {
  const repo = repository(user(20, "ADMIN"));
  const service = new UserService(repo);

  await assert.rejects(service.updateUserStatus(20, "locked", { id: 10, role: "STAFF" }), (error) => error.statusCode === 403);
  await assert.rejects(service.deleteUser(20, { id: 10, role: "STAFF" }), (error) => error.statusCode === 403);
  assert.deepEqual(repo.writes, []);
});
