import test from "node:test";
import assert from "node:assert/strict";
import { CustomerAddressRepository } from "../repositories/customer-address.repository.js";

class MemoryAddressDatabase {
  constructor(userIds = [1, 2]) {
    this.users = new Set(userIds.map(String));
    this.rows = new Map();
    this.nextId = 1;
    this.connection = { execute: (sql, params) => this.execute(sql, params) };
    this.pool = { execute: (sql, params) => this.execute(sql, params) };
  }

  getPool() { return this.pool; }
  async withTransaction(callback) { return callback(this.connection); }

  async execute(sql, params = []) {
    const query = sql.replace(/\s+/g, " ").trim().toLowerCase();
    if (query.startsWith("select id from users")) {
      return [[...(this.users.has(String(params[0])) ? [{ id: params[0] }] : [])], []];
    }
    if (query.startsWith("select") && query.includes("from customer_addresses") && query.includes("where id = ? and user_id = ?")) {
      const row = this.owned(params[1], params[0]);
      if (query.startsWith("select id, is_default")) return [[row ? { id: row.id, is_default: row.is_default } : undefined].filter(Boolean), []];
      if (query.startsWith("select id")) return [[row ? { id: row.id } : undefined].filter(Boolean), []];
      return [[row ? { ...row } : undefined].filter(Boolean), []];
    }
    if (query.startsWith("select") && query.includes("from customer_addresses") && query.includes("where user_id = ? and id = ?")) {
      const row = this.owned(params[0], params[1]);
      return [[row ? { ...row } : undefined].filter(Boolean), []];
    }
    if (query.startsWith("select id from customer_addresses where user_id = ? and id <> ?")) {
      const row = this.list(params[0]).filter((item) => String(item.id) !== String(params[1]))
        .sort((left, right) => right.updated_at.localeCompare(left.updated_at) || right.id - left.id)[0];
      return [[row ? { id: row.id } : undefined].filter(Boolean), []];
    }
    if (query.startsWith("select") && query.includes("from customer_addresses") && query.includes("where user_id = ?")) {
      const rows = this.list(params[0]);
      if (query.startsWith("select id")) {
        return [rows.map(({ id, is_default }) => ({ id, is_default })), []];
      }
      return [rows, []];
    }
    if (query.startsWith("update customer_addresses set is_default = 0")) {
      for (const row of this.list(params[0])) {
        if (row.is_default) Object.assign(row, { is_default: 0, default_user_id: null });
      }
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith("update customer_addresses set is_default = 1")) {
      const row = this.owned(params[2], params[1]);
      if (row) Object.assign(row, { is_default: 1, default_user_id: params[0], updated_at: new Date().toISOString() });
      this.assertSingleDefault(params[2]);
      return [{ affectedRows: row ? 1 : 0 }, []];
    }
    if (query.startsWith("update customer_addresses set recipient_name =")) {
      const row = this.owned(params[13], params[12]);
      if (!row) return [{ affectedRows: 0 }, []];
      const [recipient_name, phone, email, label, detail_address, province_code, province_name, ward_code, ward_name, country, is_default, default_user_id] = params;
      Object.assign(row, { recipient_name, phone, email, label, detail_address, province_code, province_name, ward_code, ward_name, country, is_default, default_user_id, updated_at: new Date().toISOString() });
      if (is_default) this.assertSingleDefault(params[13]);
      return [{ affectedRows: 1 }, []];
    }
    if (query.startsWith("insert into customer_addresses")) {
      const [user_id, recipient_name, phone, email, label, detail_address, province_code, province_name, ward_code, ward_name, country, is_default, default_user_id] = params;
      const id = this.nextId++;
      this.rows.set(String(id), { id, user_id, recipient_name, phone, email, label, detail_address, province_code, province_name, ward_code, ward_name, country, is_default, default_user_id, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      if (is_default) this.assertSingleDefault(user_id);
      return [{ insertId: id }, []];
    }
    if (query.startsWith("delete from customer_addresses")) {
      this.rows.delete(String(params[0]));
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Unmocked address SQL: ${sql}`);
  }

  list(userId) {
    return [...this.rows.values()].filter((row) => String(row.user_id) === String(userId))
      .sort((left, right) => Number(right.is_default) - Number(left.is_default) || right.updated_at.localeCompare(left.updated_at) || right.id - left.id);
  }

  owned(userId, id) {
    const row = this.rows.get(String(id));
    return row && String(row.user_id) === String(userId) ? row : null;
  }

  assertSingleDefault(userId) {
    const defaults = this.list(userId).filter((row) => row.is_default);
    assert.ok(defaults.length <= 1, `account ${userId} must have at most one default address`);
    for (const row of defaults) assert.equal(String(row.default_user_id), String(userId));
  }
}

const address = (overrides = {}) => ({
  recipientName: "Nguyen Van A",
  phone: "0901234567",
  email: "customer@example.test",
  label: "home",
  detailAddress: "12 Nguyen Hue",
  provinceCode: "79",
  provinceName: "Ho Chi Minh",
  wardCode: "26734",
  wardName: "Ben Nghe",
  country: "Vietnam",
  isDefault: false,
  ...overrides
});

test("address book CRUD keeps one default per account and scopes every record to its owner", async () => {
  const database = new MemoryAddressDatabase();
  const repository = new CustomerAddressRepository(database);
  const first = await repository.createForUser(1, address());
  const second = await repository.createForUser(1, address({ label: "office", detailAddress: "20 Le Loi" }));

  assert.equal(first.isDefault, true, "the first address becomes the default automatically");
  assert.equal(second.isDefault, false);
  const edited = await repository.updateForUser(1, second.id, address({ label: "office", detailAddress: "22 Le Loi", isDefault: true }));
  assert.equal(edited.detailAddress, "22 Le Loi");
  assert.deepEqual((await repository.listByUserId(1)).filter((item) => item.isDefault).map((item) => item.id), [second.id]);

  await repository.setDefaultForUser(1, first.id);
  assert.deepEqual((await repository.listByUserId(1)).filter((item) => item.isDefault).map((item) => item.id), [first.id]);
  const deletion = await repository.deleteForUser(1, first.id);
  assert.equal(deletion.defaultAddress.id, second.id, "deleting the default promotes another saved address");
  assert.equal((await repository.listByUserId(2)).length, 0);

  await assert.rejects(repository.updateForUser(2, second.id, address()), (error) => error.code === "CUSTOMER_ADDRESS_NOT_FOUND");
  await assert.rejects(repository.deleteForUser(2, second.id), (error) => error.code === "CUSTOMER_ADDRESS_NOT_FOUND");
  assert.equal((await repository.listByUserId(1)).length, 1, "another account cannot modify or remove this address");
});
