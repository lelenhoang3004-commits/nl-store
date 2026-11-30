import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  assertQaConnectionScope,
  assertQaDatabaseEnvironment,
  assertSchemaOnlyGrants
} from "../scripts/lib/qa-database-safety.js";
import { prepareQaRepairSql } from "../scripts/lib/qa-schema-sql.js";

const config = Object.freeze({
  host: "qa.tidb.example.test",
  port: 4000,
  database: "n_l_shop_qa",
  user: "nl_qa_migrator",
  ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }
});

function approvedEnvironment(overrides = {}) {
  return {
    TIDB_ENABLE_SSL: "true",
    NLSTORE_QA_HOST_CONFIRMED: config.host,
    NLSTORE_QA_PORT_CONFIRMED: String(config.port),
    NLSTORE_QA_DATABASE_CONFIRMED: config.database,
    NLSTORE_QA_USER_CONFIRMED: config.user,
    NLSTORE_QA_ACCESS_CONFIRMED: "SCHEMA_ONLY",
    NLSTORE_QA_CLUSTER_ISOLATED: "YES",
    CHECKOUT_IDEMPOTENCY_QA_CONFIRMED: "YES",
    NLSTORE_QA_SCHEMA_CONFIRMED: "YES",
    ...overrides
  };
}

test("QA target requires explicit exact host, database, user, TLS, and schema-only confirmations", () => {
  assert.deepEqual(
    assertQaDatabaseEnvironment(config, {
      confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED",
      environment: approvedEnvironment()
    }),
    { host: config.host, port: config.port, database: config.database, user: config.user }
  );

  for (const overrides of [
    { NLSTORE_QA_HOST_CONFIRMED: "production.example.test" },
    { NLSTORE_QA_PORT_CONFIRMED: "3306" },
    { NLSTORE_QA_DATABASE_CONFIRMED: "n_l_shop" },
    { NLSTORE_QA_USER_CONFIRMED: "root" },
    { NLSTORE_QA_ACCESS_CONFIRMED: "ALL_DATABASES" },
    { NLSTORE_QA_CLUSTER_ISOLATED: "NO" },
    { TIDB_ENABLE_SSL: "false" },
    { CHECKOUT_IDEMPOTENCY_QA_CONFIRMED: "NO" }
  ]) {
    assert.throws(() => assertQaDatabaseEnvironment(config, {
      confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED",
      environment: approvedEnvironment(overrides)
    }));
  }
});

test("QA target rejects production names, local endpoints, and unverified TLS", () => {
  const environment = approvedEnvironment();
  assert.throws(() => assertQaDatabaseEnvironment({ ...config, database: "n_l_shop" }, {
    confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED", environment
  }));
  assert.throws(() => assertQaDatabaseEnvironment({ ...config, host: "127.0.0.1" }, {
    confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED",
    environment: approvedEnvironment({ NLSTORE_QA_HOST_CONFIRMED: "127.0.0.1" })
  }));
  assert.throws(() => assertQaDatabaseEnvironment({ ...config, ssl: false }, {
    confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED", environment
  }));
});

test("QA grants allow only the selected schema and harmless global USAGE", () => {
  assert.equal(assertSchemaOnlyGrants([
    { grant: "GRANT USAGE ON *.* TO 'nl_qa_migrator'@'%'" },
    { grant: "GRANT ALL PRIVILEGES ON `n_l_shop_qa`.* TO 'nl_qa_migrator'@'%'" }
  ], "n_l_shop_qa"), true);

  for (const grant of [
    "GRANT SELECT ON *.* TO 'nl_qa_migrator'@'%'",
    "GRANT SELECT ON `n_l_shop`.* TO 'nl_qa_migrator'@'%'",
    "GRANT 'database_admin' TO 'nl_qa_migrator'@'%'",
    "GRANT CREATE ON `n_l_shop_qa`.* TO 'nl_qa_migrator'@'%' WITH GRANT OPTION"
  ]) {
    assert.throws(() => assertSchemaOnlyGrants([{ grant }], "n_l_shop_qa"));
  }
});

test("QA connection identity and grants are verified before any migration can run", async () => {
  const calls = [];
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith("SELECT DATABASE")) {
        return [[{ database_name: "n_l_shop_qa", current_user: "nl_qa_migrator@%" }]];
      }
      return [[
        { grant: "GRANT USAGE ON *.* TO 'nl_qa_migrator'@'%'" },
        { grant: "GRANT CREATE, ALTER ON `n_l_shop_qa`.* TO 'nl_qa_migrator'@'%'" }
      ]];
    }
  };

  await assertQaConnectionScope(connection, config);
  assert.deepEqual(calls, ["SELECT DATABASE() AS database_name, CURRENT_USER() AS current_user", "SHOW GRANTS"]);

  const wrongUserConnection = {
    async query(sql) {
      if (sql.startsWith("SELECT DATABASE")) return [[{ database_name: "n_l_shop_qa", current_user: "root@%" }]];
      throw new Error("grant query must not occur for a mismatched user");
    }
  };
  await assert.rejects(assertQaConnectionScope(wrongUserConnection, config), /confirmed QA user/);
});

test("QA schema preparation retargets only the reviewed schema repair and rejects destructive SQL", async () => {
  const sql = await readFile(new URL("../../database/repair_tidb_schema.sql", import.meta.url), "utf8");
  const prepared = prepareQaRepairSql(sql, "n_l_shop_qa");
  assert.match(prepared.statements[0], /^USE `n_l_shop_qa`$/);
  assert.doesNotMatch(prepared.sql, /^USE `n_l_shop`;/m);
  assert.ok(prepared.expectedTables.length >= 20);
  assert.ok(prepared.statements.length > prepared.expectedTables.length);
  assert.throws(() => prepareQaRepairSql("USE `n_l_shop`; DROP TABLE `users`;", "n_l_shop_qa"));
  assert.throws(() => prepareQaRepairSql("USE `n_l_shop`; CREATE TABLE `x` (id INT);", "n_l_shop"));
});

test("QA schema runner checks scope and preserves existing QA data before DDL", async () => {
  const script = await readFile(new URL("../scripts/apply-tidb-schema-qa.js", import.meta.url), "utf8");
  const environmentCheck = script.indexOf("assertQaDatabaseEnvironment");
  const connectCall = script.indexOf("mysql.createConnection");
  const connectionCheck = script.indexOf("await assertQaConnectionScope(connection");
  const tableCheck = script.indexOf("information_schema.tables");
  const firstDdl = script.indexOf("connection.query(repair.statements[index])");

  assert.ok(environmentCheck >= 0 && environmentCheck < connectCall);
  assert.ok(connectionCheck > connectCall && connectionCheck < tableCheck);
  assert.ok(tableCheck < firstDdl);
  assert.match(script, /NLSTORE_QA_EMPTY_DATABASE_CONFIRMED/);
  assert.match(script, /NLSTORE_QA_SCHEMA_BACKUP_CONFIRMED/);
  assert.doesNotMatch(script, /restore_tidb_data\.sql/);
});
