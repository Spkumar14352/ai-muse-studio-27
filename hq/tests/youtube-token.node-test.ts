import test from "node:test";
import assert from "node:assert/strict";
import { connectionStatus, renewAccessToken } from "../../src/lib/hq/youtube-token.server.ts";
import { storedStatus } from "../../src/lib/hq/social-account-probe.server.ts";

const now = Date.parse("2026-12-31T06:00:00Z");
const row = { platform: "youtube", status: "connected", account_id: "UC1", expires_at: "2026-11-18T11:21:26Z", refresh_token_encrypted: "x", refresh_iv: "y" };
const secrets = { refreshToken: "refresh-secret", clientId: "id", clientSecret: "client-secret" };
const reply = (data: unknown, status = 200): typeof fetch => async () => Response.json(data, { status });

test("an expired YouTube token with a refresh token renews instead of asking to reconnect", () => {
  assert.equal(connectionStatus(row, now), "renewable");
  assert.equal(connectionStatus({ ...row, expires_at: "2026-12-31T07:00:00Z" }, now), "unverified");
});
test("reconnect is still required when renewal is impossible", () => {
  assert.equal(connectionStatus({ ...row, refresh_token_encrypted: null }, now), "reconnect");
  assert.equal(connectionStatus({ ...row, refresh_iv: null }, now), "reconnect");
  assert.equal(connectionStatus({ ...row, status: "expired" }, now), "reconnect");
  assert.equal(connectionStatus({ ...row, account_id: null }, now), "reconnect");
  assert.equal(connectionStatus({ ...row, expires_at: "bad" }, now), "reconnect");
  assert.equal(connectionStatus({ ...row, platform: "instagram" }, now), "reconnect");
});
test("scheduling and publishing keep the strict rule", () => assert.equal(storedStatus(row, now), "reconnect"));
test("renewal separates a revoked grant from an outage", async () => {
  assert.deepEqual(await renewAccessToken(secrets, reply({ access_token: "fresh" })), { token: "fresh" });
  assert.deepEqual(await renewAccessToken(secrets, reply({ error: "invalid_grant" }, 400)), { failed: "revoked" });
  assert.deepEqual(await renewAccessToken(secrets, reply({ error: "invalid_client" }, 401)), { failed: "unavailable" });
  assert.deepEqual(await renewAccessToken(secrets, async () => { throw new Error("down"); }), { failed: "unavailable" });
});
test("renewal sends secrets only in the body, to Google's token endpoint", async () => {
  await renewAccessToken(secrets, async (url, init) => {
    assert.equal(String(url), "https://oauth2.googleapis.com/token");
    assert.equal(init?.redirect, "error");
    assert.match(String(init?.body), /refresh_token=refresh-secret/);
    return Response.json({ access_token: "fresh" });
  });
});
