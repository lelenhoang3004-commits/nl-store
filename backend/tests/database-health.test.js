import test from "node:test";
import assert from "node:assert/strict";
import { findMissingRequiredTables, getRequiredSchemaTables } from "../utils/database.util.js";

test("schema health check reports missing business tables and clears present ones", () => {
  const missing = findMissingRequiredTables([{ table_name: "users" }, { table_name: "products" }]);

  assert.equal(missing.includes("users"), false);
  assert.equal(missing.includes("products"), false);
  assert.equal(missing.includes("orders"), true);
  assert.equal(missing.includes("customer_addresses"), true);
  assert.equal(missing.includes("checkout_idempotency"), false);
  assert.equal(missing.includes("payment_methods"), true);
  assert.equal(findMissingRequiredTables([], getRequiredSchemaTables(true)).includes("checkout_idempotency"), true);
});
