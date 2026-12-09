import test from "node:test";
import assert from "node:assert/strict";
import { AuthController } from "../controllers/auth.controller.js";
import { appConfig } from "../config/app.config.js";

function responseStub() {
  return {
    cookies: [],
    redirects: [],
    setHeader() {},
    cookie(...args) { this.cookies.push(args); },
    clearCookie(...args) { this.clearedCookie = args; },
    redirect(url) { this.redirects.push(url); return url; }
  };
}

test("OAuth callback rejects a valid signed state that is not bound to the initiating browser", async () => {
  let issuedState = "";
  let callbackCount = 0;
  const controller = new AuthController({
    getOAuthAuthorization(_provider, state) {
      issuedState = state;
      return `https://provider.example/authorize?state=${encodeURIComponent(state)}`;
    },
    async handleOAuthCallback() {
      callbackCount += 1;
      throw new Error("callback should not run");
    }
  });
  const startResponse = responseStub();
  await controller.oauthStart("google")({}, startResponse, assert.fail);

  assert.equal(startResponse.cookies[0][0], "fashion_oauth_google_state");
  assert.equal(startResponse.cookies[0][1], issuedState);
  assert.deepEqual(startResponse.cookies[0][2], {
    httpOnly: true,
    secure: appConfig.isProduction,
    sameSite: "lax",
    signed: true,
    maxAge: 10 * 60 * 1000,
    path: "/api/v1/auth/google/callback"
  });

  const callbackResponse = responseStub();
  await controller.oauthCallback("google")({
    query: { code: "authorization-code", state: issuedState },
    signedCookies: { fashion_oauth_google_state: "state-from-another-browser" }
  }, callbackResponse, assert.fail);

  assert.equal(callbackCount, 0);
  assert.equal(callbackResponse.clearedCookie[0], "fashion_oauth_google_state");
  const errorQuery = callbackResponse.redirects[0].split("#")[1].split("?")[1];
  assert.match(new URLSearchParams(errorQuery).get("error"), /OAuth/);
});

test("OAuth callback accepts the state cookie issued to the initiating browser", async () => {
  let issuedState = "";
  let callbackCount = 0;
  const controller = new AuthController({
    getOAuthAuthorization(_provider, state) {
      issuedState = state;
      return "https://provider.example/authorize";
    },
    async handleOAuthCallback() {
      callbackCount += 1;
      return {
        user: { id: 1 }, accessToken: "access", refreshToken: "refresh",
        tokenType: "Bearer", expiresIn: 900
      };
    }
  });
  await controller.oauthStart("google")({}, responseStub(), assert.fail);
  const callbackResponse = responseStub();

  await controller.oauthCallback("google")({
    query: { code: "authorization-code", state: issuedState },
    signedCookies: { fashion_oauth_google_state: issuedState }
  }, callbackResponse, assert.fail);

  assert.equal(callbackCount, 1);
  assert.equal(callbackResponse.clearedCookie[0], "fashion_oauth_google_state");
  assert.match(callbackResponse.redirects[0], /#auth-callback/);
});

test("OAuth state remains verifiable after the backend controller is recreated", async () => {
  let issuedState = "";
  let callbackCount = 0;
  const initialInstance = new AuthController({
    getOAuthAuthorization() { return "https://provider.example/authorize"; }
  });
  const startResponse = responseStub();
  await initialInstance.oauthStart("google")({}, startResponse, assert.fail);
  issuedState = startResponse.cookies[0][1];

  const restartedInstance = new AuthController({
    async handleOAuthCallback() {
      callbackCount += 1;
      return {
        user: { id: 2 }, accessToken: "access", refreshToken: "refresh",
        tokenType: "Bearer", expiresIn: 900
      };
    }
  });
  const callbackResponse = responseStub();
  await restartedInstance.oauthCallback("google")({
    query: { code: "synthetic-authorization-code", state: issuedState },
    signedCookies: { fashion_oauth_google_state: issuedState }
  }, callbackResponse, assert.fail);

  assert.equal(callbackCount, 1);
  assert.match(callbackResponse.redirects[0], /#auth-callback/);
});

test("OAuth success redirects contain the access token but logs never record the redirect or token", async () => {
  const logs = [];
  const originalLog = console.log;
  let issuedState = "";
  const controller = new AuthController({
    getOAuthAuthorization(_provider, state) {
      issuedState = state;
      return "https://provider.example/authorize";
    },
    async handleOAuthCallback() {
      return {
        user: { id: 7, email: "qa@example.invalid" }, accessToken: "oauth-access-token-secret",
        refreshToken: "oauth-refresh-token-secret", tokenType: "Bearer", expiresIn: 900
      };
    }
  });
  await controller.oauthStart("google")({}, responseStub(), assert.fail);
  const response = responseStub();
  console.log = (line) => logs.push(String(line));
  try {
    await controller.oauthCallback("google")({
      query: { code: "oauth-authorization-code-secret", state: issuedState },
      signedCookies: { fashion_oauth_google_state: issuedState }
    }, response, assert.fail);
  } finally {
    console.log = originalLog;
  }

  assert.match(response.redirects[0], /oauth-access-token-secret/);
  const logText = logs.join("\n");
  assert.doesNotMatch(logText, /oauth-access-token-secret|oauth-refresh-token-secret|oauth-authorization-code-secret|qa@example\.invalid/);
  assert.match(logText, /\[Google OAuth\] callback completed/);
});
