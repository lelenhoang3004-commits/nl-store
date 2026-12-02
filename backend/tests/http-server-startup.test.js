import test from "node:test";
import assert from "node:assert/strict";
import { startHttpServer } from "../utils/http-server-startup.util.js";

test("HTTP listener starts before database schema initialization", async () => {
  const events = [];
  let resolveSchemas;
  const server = { listening: true };
  const result = startHttpServer({
    app: {
      listen(port, onListening) {
        events.push(`listen:${port}`);
        onListening();
        return server;
      }
    },
    port: 10000,
    initializeSchemas() {
      events.push("initialize-schemas");
      return new Promise((resolve) => { resolveSchemas = resolve; });
    },
    onListening() { events.push("listening"); },
    onSchemaError() { assert.fail("Schema initialization should not fail in this test."); }
  });

  assert.equal(result, server);
  assert.deepEqual(events, ["listen:10000", "listening"]);

  await Promise.resolve();
  assert.deepEqual(events, ["listen:10000", "listening", "initialize-schemas"]);
  resolveSchemas();
});
