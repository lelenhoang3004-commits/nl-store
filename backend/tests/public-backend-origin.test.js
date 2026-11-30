import test from "node:test";
import assert from "node:assert/strict";
import { resolvePublicBackendOrigin } from "../config/public-backend-origin.js";

test("production callback fallback uses the primary Render backend", () => {
  assert.equal(
    resolvePublicBackendOrigin({ NODE_ENV: "production" }),
    "https://nl-store.onrender.com"
  );
});

test("Render external URL takes precedence and is normalized", () => {
  assert.equal(
    resolvePublicBackendOrigin({ NODE_ENV: "production", RENDER_EXTERNAL_URL: "https://nl-store.onrender.com/" }),
    "https://nl-store.onrender.com"
  );
});

test("explicit public backend origin takes precedence over Render default", () => {
  assert.equal(
    resolvePublicBackendOrigin({ NODE_ENV: "production", PUBLIC_BACKEND_ORIGIN: "https://api.example.test/", RENDER_EXTERNAL_URL: "https://other.onrender.com" }),
    "https://api.example.test"
  );
});

test("development callback fallback stays local", () => {
  assert.equal(resolvePublicBackendOrigin({ NODE_ENV: "development" }), "http://localhost:5000");
});
