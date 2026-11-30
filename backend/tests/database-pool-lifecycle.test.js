import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../utils/database.util.js";

const config = {
  database: "qa_n_l_shop",
  source: "test",
  connectionLimit: 2,
  acquireTimeout: 20,
  healthCheckTimeout: 20
};

test("a failed health check does not close or replace the shared pool", async () => {
  let poolCreations = 0;
  let poolCloses = 0;
  let shouldFail = true;
  const pool = {
    async execute() {
      if (shouldFail) throw new Error("temporary database timeout");
      return [[{ table_name: "products" }], []];
    },
    async end() { poolCloses += 1; }
  };
  const client = new DatabaseClient(config, () => {
    poolCreations += 1;
    return pool;
  });

  const first = await client.healthCheck();
  assert.equal(first.healthy, false);
  assert.strictEqual(client.getPool(), pool);
  assert.equal(poolCloses, 0);

  shouldFail = false;
  const second = await client.healthCheck();
  assert.equal(second.healthy, false); // An incomplete fixture is reported, without pool teardown.
  assert.strictEqual(client.getPool(), pool);
  assert.equal(poolCreations, 1);
  assert.equal(poolCloses, 0);
});

test("the shared pool closes only through the explicit shutdown lifecycle", async () => {
  let poolCreations = 0;
  let poolCloses = 0;
  const pool = {
    async execute() { return [[], []]; },
    async end() { poolCloses += 1; }
  };
  const client = new DatabaseClient(config, () => {
    poolCreations += 1;
    return pool;
  });

  assert.strictEqual(client.getPool(), pool);
  await Promise.all([client.closePool(), client.closePool()]);
  assert.equal(poolCloses, 1);
  assert.equal(client.pool, null);
  assert.equal(poolCreations, 1);
});

test("a connection acquired after the caller timeout is released instead of leaked", async () => {
  let finishAcquire;
  let releases = 0;
  const client = new DatabaseClient({ ...config, acquireTimeout: 5 }, () => ({
    getConnection() {
      return new Promise((resolve) => { finishAcquire = resolve; });
    },
    async end() {}
  }));

  await assert.rejects(client.getConnection(), { code: "DATABASE_CONNECTION_UNAVAILABLE" });
  finishAcquire({ release() { releases += 1; } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(releases, 1);
});
