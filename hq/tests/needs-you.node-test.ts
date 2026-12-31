import test from "node:test";
import assert from "node:assert/strict";
import { needsYou } from "../src/needs-you.ts";
import type { Metrics } from "../src/types.ts";

const calm = {
  payments_health: { webhook_errors: 0, webhook_recent_errors: [], stuck: [] },
  churn_risk: [], hot_leads: [], failure_errors: [], support: { waiting_now: 0 },
} as unknown as Metrics;
const risk = (reason: string) => ({ email: "a@example.com", reason });

test("nothing to do gives an empty queue", () => assert.deepEqual(needsYou(calm), []));

test("payment problems come first and opportunities last", () => {
  const ids = needsYou({
    ...calm,
    payments_health: { webhook_errors: 2, webhook_recent_errors: [], stuck: [{ inr: 499 }, { inr: 799 }] },
    churn_risk: [risk("payment problem"), risk("auto-renew off")], hot_leads: [{}], support: { waiting_now: 1 },
  } as unknown as Metrics);
  assert.deepEqual(ids.map((n) => n.id), ["webhooks", "renewals", "support", "checkouts", "churn", "leads"]);
  assert.match(ids[3].title, /₹1,298/);
  assert.equal(ids.at(-1)?.tone, "good");
});

test("one-off generation errors stay out of the queue", () => {
  const err = (c: number) => ({ ...calm, failure_errors: [{ action: "image", error: "timeout", c, last_at: new Date().toISOString() }] }) as unknown as Metrics;
  assert.equal(needsYou(err(2)).length, 0);
  assert.equal(needsYou(err(3))[0].id, "failures");
});
