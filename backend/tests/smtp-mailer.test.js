import test from "node:test";
import assert from "node:assert/strict";
import { isSmtpRecipientAccepted } from "../utils/smtp-mailer.util.js";

test("SMTP success requires the requested recipient to be accepted", () => {
  assert.equal(isSmtpRecipientAccepted(["customer@example.com"], " Customer@Example.com "), true);
  assert.equal(isSmtpRecipientAccepted([{ address: "customer@example.com" }], "customer@example.com"), true);
  assert.equal(isSmtpRecipientAccepted([], "customer@example.com"), false);
  assert.equal(isSmtpRecipientAccepted(["other@example.com"], "customer@example.com"), false);
  assert.equal(isSmtpRecipientAccepted(undefined, "customer@example.com"), false);
});
