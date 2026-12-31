import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketingReadiness, paidMediaEnabled, renderEnabled, readMarketingBody } from "../../src/lib/hq/marketing-readiness.server.ts";
const owner = "11111111-1111-4111-8111-111111111111";
const request = (body: BodyInit, headers: Record<string,string> = {}) => new Request("https://example.com/api/hq/marketing", { method: "POST", headers: { "content-type": "application/json", ...headers }, body, duplex: "half" } as RequestInit);
test("M7 configuration is default-off and never serializes credentials or owner", () => {
  assert.deepEqual(marketingReadiness(owner, {}), { publishingMode: "dry-run", livePublishingChannels: [], paidMediaEnabled: false, renderEnabled: false, backgroundDryRunEnabled: false });
  const env = { FAL_KEY: "test-provider-key", HQ_MARKETING_AI_ENABLED: "true", HQ_MARKETING_RENDER_ENABLED: "true", VIDEO_SERVER_RENDER_ENABLED: "true", HQ_DRY_RUN_WORKER_OWNER_ID: owner, HQ_DRY_RUN_WORKER_SECRET: "x".repeat(40), HQ_DRY_RUN_WORKER_ENABLED: "true" };
  const result = marketingReadiness(owner, env);
  assert.deepEqual(result, { publishingMode: "dry-run", livePublishingChannels: [], paidMediaEnabled: true, renderEnabled: true, backgroundDryRunEnabled: true });
  assert.equal(marketingReadiness("different-owner", env).backgroundDryRunEnabled, false);
  assert.ok(!JSON.stringify(result).includes(env.FAL_KEY));
  assert.ok(!JSON.stringify(result).includes(owner));
  assert.ok(!JSON.stringify(result).includes(env.HQ_DRY_RUN_WORKER_SECRET));
});
test("M7 configuration requires exact opt-in and credentials", () => {
  assert.equal(paidMediaEnabled({ HQ_MARKETING_AI_ENABLED: "TRUE", FAL_KEY: "fixture" }), false);
  assert.equal(paidMediaEnabled({ HQ_MARKETING_AI_ENABLED: "true" }), false);
  assert.equal(paidMediaEnabled({ FAL_KEY: "fixture" }), false);
  assert.equal(renderEnabled({ HQ_MARKETING_RENDER_ENABLED: "true" }), false);
});
test("M7 JSON parser accepts ordinary and multilingual request bodies", async () => {
  const payload = { action: "save", facts: "తెలుగు".repeat(1000) };
  assert.deepEqual(await readMarketingBody(request(JSON.stringify(payload), { "content-type": "application/json; charset=UTF-8" })), { ok: true, body: payload });
});
test("M7 rejects malformed, non-object, wrong MIME and invalid UTF-8 bodies", async () => {
  for (const body of ["{", "[]", "null", '"text"']) assert.equal((await readMarketingBody(request(body))).ok, false);
  assert.deepEqual(await readMarketingBody(request("{}", { "content-type": "text/plain" })), { ok: false, error: "Expected application/json", status: 415 });
  assert.equal((await readMarketingBody(request(new Uint8Array([0xff])))).ok, false);
});
test("M7 rejects oversized declared and streamed bodies", async () => {
  assert.deepEqual(await readMarketingBody(request("{}", { "content-length": "64001" })), { ok: false, error: "Request too large", status: 413 });
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(64001)); }, cancel() { cancelled = true; } });
  assert.deepEqual(await readMarketingBody(request(stream)), { ok: false, error: "Request too large", status: 413 });
  assert.equal(cancelled, true);
  assert.equal((await readMarketingBody(request(JSON.stringify({ facts: "a".repeat(16000) })))).ok, false);
});
test("M7 route preserves admin gate before readiness and shares actual generation/render gates", () => {
  const file = (path: string) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  const route = file("src/routes/api/hq/marketing.ts");
  assert.ok(route.indexOf('isAdmin !== true') < route.indexOf('body.action === "readiness"'));
  assert.ok(!route.includes("await request.text()"));
  assert.match(file("src/lib/hq/marketing-media.server.ts"), /paidMediaEnabled as enabled/);
  assert.match(file("src/lib/hq/marketing-render.server.ts"), /renderEnabled as enabled/);
});
