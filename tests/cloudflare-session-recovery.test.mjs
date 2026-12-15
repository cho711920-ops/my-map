import assert from "node:assert/strict";
import test from "node:test";

import { listingReadEnv } from "../cloudflare/src/listing-read-retry.js";
import { createSessionToken, SESSION_COOKIE } from "../cloudflare/src/security.js";
import worker from "../cloudflare/src/worker.js";

async function sessionFixture({ local = false, linked = false, configured = false } = {}) {
  const email = "staff@example.invalid";
  const account = { username: "agent1", active: 1, session_version: 2, linked_email: linked ? email : "" };
  const profile = { email, active: 1, role: "member" };
  const state = { unavailable: "", failures: 0, account, profile };
  const env = listingReadEnv({
    SESSION_SECRET: "synthetic-only-test-session-more-than-32-characters",
    ALLOWED_EMAILS: "owner@example.invalid" + (configured ? "," + email : ""),
    DB: {
      prepare(sql) {
        const table = sql.match(/FROM (local_accounts|allowed_users) /)?.[1];
        assert.ok(table, "session checks must only read account data");
        return { bind() {
          return { async first() {
            if (state.unavailable === table) {
              state.failures++;
              throw new Error("D1_ERROR: DB is overloaded (private-query-diagnostic)");
            }
            return table === "local_accounts" ? state.account : state.profile;
          } };
        } };
      }
    }
  }, async () => {}); // Exercise the normal SELECT retry path without sleeping.
  const identity = local
    ? { authType: "local", username: account.username, sessionVersion: account.session_version }
    : { authType: "google", email };
  const token = await createSessionToken(identity, env);
  state.check = (value = token) => worker.fetch(new Request("https://fixture.invalid/api/session", {
    headers: { cookie: SESSION_COOKIE + "=" + value }
  }), env);
  return state;
}

for (const [label, options, table] of [
  ["Google", {}, "allowed_users"],
  ["configured non-owner Google", { configured: true }, "allowed_users"],
  ["local", { local: true }, "local_accounts"],
  ["linked Google", { local: true, linked: true }, "allowed_users"]
]) {
  test(`${label} session survives a failed account lookup without granting access`, async () => {
    const state = await sessionFixture(options);
    assert.equal((await state.check()).status, 200);
    state.unavailable = table;
    const failure = await state.check();
    assert.equal(state.failures, 3);
    assert.equal(failure.status, 503);
    assert.equal(failure.headers.get("set-cookie"), null);
    assert.match(failure.headers.get("cache-control"), /no-store/);
    const body = await failure.json();
    assert.equal(body.ok, false);
    assert.doesNotMatch(JSON.stringify(body), /private-query-diagnostic|@|agent1/);

    state.unavailable = "";
    assert.equal((await state.check()).status, 200, "same token after recovery");
    (table === "local_accounts" ? state.account : state.profile).active = 0;
    const revoked = await state.check();
    assert.equal(revoked.status, 403);
    assert.match(revoked.headers.get("set-cookie"), /Max-Age=0/);
  });
}

test("missing, rotated and invalid sessions still clear the cookie", async () => {
  const state = await sessionFixture({ local: true });
  state.account.session_version++;
  assert.equal((await state.check()).status, 403);
  state.account = null;
  const missing = await state.check();
  assert.equal(missing.status, 403);
  assert.match(missing.headers.get("set-cookie"), /Max-Age=0/);
  const invalid = await state.check("invalid");
  assert.equal(invalid.status, 401);
  assert.match(invalid.headers.get("set-cookie"), /Max-Age=0/);
});
