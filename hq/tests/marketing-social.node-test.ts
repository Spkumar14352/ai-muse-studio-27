import test from "node:test";
import assert from "node:assert/strict";
import { probeAccount, storedStatus, missingScopes, REQUIRED_SCOPES, isSocialPlatform } from "../../src/lib/hq/social-account-probe.server.ts";

const graph = "https://graph.facebook.com/v23.0";
const token = "mock-secret";
const fixture = (responses: { status?: number; data: unknown }[]) => {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + token);
    assert.ok(!String(url).includes(token));
    calls.push(String(url));
    const next = responses.shift();
    assert.ok(next, "Unexpected request");
    return Response.json(next.data, { status: next.status ?? 200 });
  };
  return { calls, fetcher };
};
const metaGrants = (platform: "facebook" | "instagram") => ({ data: REQUIRED_SCOPES[platform].map(permission => ({ permission, status: "granted" })) });
test("platform allowlist and expiry fail closed", () => {
  assert.equal(isSocialPlatform("linkedin"), false);
  assert.equal(storedStatus({ status: "connected", account_id: "a", expires_at: "bad" }), "reconnect");
  assert.equal(storedStatus({ status: "connected", account_id: "a", expires_at: new Date(1000).toISOString() }, 1000), "reconnect");
  assert.equal(storedStatus({ status: "connected", account_id: "a", expires_at: null }), "unverified");
  assert.equal(missingScopes("youtube", []).length, 2);
});
test("YouTube only verifies identity, even when scope snapshot is complete", async () => {
  const f = fixture([{ data: { items: [{ id: "channel" }] } }]);
  const r = await probeAccount("youtube", "channel", token, REQUIRED_SCOPES.youtube, "provider-response", graph, f.fetcher);
  assert.equal(r.status, "identity-verified");
  assert.match(f.calls[0], /youtube\/v3\/channels/);
  assert.equal(f.calls.length, 1);
});
test("YouTube does not accept a different channel or claim paginated results are exhaustive", async () => {
  for (const more of [false, true]) {
    const f = fixture([{ data: { items: [{ id: "different" }], ...(more ? { nextPageToken: "next" } : {}) } }]);
    assert.equal((await probeAccount("youtube", "channel", token, [], undefined, graph, f.fetcher)).status, more ? "unknown" : "reconnect");
  }
});
test("Facebook grant and Page task checks use read endpoints", async () => {
  const f = fixture([{ data: metaGrants("facebook") }, { data: { data: [{ id: "page", tasks: ["CREATE_CONTENT"] }] } }]);
  assert.equal((await probeAccount("facebook", "page", token, [], undefined, graph, f.fetcher)).status, "verified");
  assert.match(f.calls[0], /me\/permissions/);
  assert.match(f.calls[1], /me\/accounts/);
  assert.ok(!f.calls[1].includes("instagram_business_account"));
});
test("Instagram checks the linked professional account, not Page ID", async () => {
  const f = fixture([{ data: metaGrants("instagram") }, { data: { data: [{ id: "page", tasks: ["MANAGE"], instagram_business_account: { id: "ig" } }] } }]);
  assert.equal((await probeAccount("instagram", "ig", token, [], undefined, graph, f.fetcher)).status, "verified");
});
test("declined grants and missing tasks cannot pass", async () => {
  let f = fixture([{ data: { data: [{ permission: "pages_show_list", status: "declined" }] } }]);
  assert.equal((await probeAccount("facebook", "page", token, REQUIRED_SCOPES.facebook, "provider-response", graph, f.fetcher)).status, "reconnect");
  assert.equal(f.calls.length, 1);
  f = fixture([{ data: metaGrants("facebook") }, { data: { data: [{ id: "page", tasks: ["ANALYZE"] }] } }]);
  assert.equal((await probeAccount("facebook", "page", token, [], undefined, graph, f.fetcher)).status, "reconnect");
});
test("provider errors never expose tokens or raw provider payloads", async () => {
  for (const code of [401, 403, 429, 500]) {
    const f = fixture([{ status: code, data: { error: token } }]);
    const result = await probeAccount("youtube", "channel", token, [], null, graph, f.fetcher);
    assert.equal(result.status, code === 401 ? "reconnect" : "unknown");
    assert.ok(!JSON.stringify(result).includes(token));
  }
});
