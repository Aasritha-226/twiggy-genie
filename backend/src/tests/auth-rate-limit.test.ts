import test from "node:test";
import assert from "node:assert/strict";
import { AUTH_RATE_LIMITED_RESPONSE, isAuthProviderRateLimit } from "../utils/auth-rate-limit.js";

test("auth rate limits recognize provider status and message without exposing provider details", () => {
  assert.equal(isAuthProviderRateLimit({ status: 429, message: "rate limit" }), true);
  assert.equal(isAuthProviderRateLimit({ message: "Too many requests" }), true);
  assert.equal(isAuthProviderRateLimit({ message: "invalid credentials" }), false);
  assert.equal(isAuthProviderRateLimit(null), false);
  assert.deepEqual(AUTH_RATE_LIMITED_RESPONSE, {
    error: "Account access is temporarily rate-limited. Wait before trying again.",
    code: "AUTH_RATE_LIMITED",
  });
});
