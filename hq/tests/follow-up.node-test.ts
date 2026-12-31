import test from "node:test";
import assert from "node:assert/strict";
import { mailLink, message, storeFollowUps, waNumber, whatsappLink, type Person } from "../src/follow-up.ts";

const now = Date.parse("2026-12-31T06:00:00Z");
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
const order = (x: object) => ({ id: "o1", product_id: "p1", product_name: "Blueprint", customer_name: "Sample Buyer", email: "a@example.com", phone: "9876543210",
  total_paise: 49900, paid_paise: 0, status: "pending", created_at: ago(5), payment_env: "live", ...x });
const products = [{ id: "p1", slug: "blueprint", external_checkout_url: null }];

test("phone numbers become WhatsApp numbers only when they are usable", () => {
  assert.equal(waNumber("98765 43210"), "919876543210");
  assert.equal(waNumber("09876543210"), "919876543210");
  assert.equal(waNumber("+91 98765-43210"), "919876543210");
  assert.equal(waNumber("+1 415 555 0123"), "14155550123");
  for (const bad of [null, "", "12345", "1234567890", "+123"]) assert.equal(waNumber(bad), null);
});
test("unpaid checkouts are listed once, after an hour, inside the period", () => {
  const list = storeFollowUps([order({}), order({ id: "o2", created_at: ago(9) }), order({ id: "o3", email: "b@example.com", created_at: ago(0.5) }), order({ id: "o4", email: "c@example.com", created_at: ago(24 * 40) })], products, 30, now);
  assert.deepEqual(list.map((p) => p.key), ["checkout:o1"]);
  assert.equal(list[0].link, "https://pay.prodxstore.com/checkout/blueprint");
});
test("someone who paid later, or a test order, is never chased", () => {
  assert.equal(storeFollowUps([order({}), order({ id: "o2", status: "paid", paid_paise: 49900, created_at: ago(2) })], products, 30, now).length, 0);
  assert.equal(storeFollowUps([order({ payment_env: "test" })], products, 30, now).length, 0);
});
test("an unpaid balance asks only for what is left", () => {
  const [p] = storeFollowUps([order({ status: "partially_paid", paid_paise: 20000 })], products, 30, now);
  assert.equal(p.kind, "balance"); assert.equal(p.amount, 299); assert.equal(p.link, "https://pay.prodxstore.com/order/o1");
});
test("messages are complete, encoded, and promise no discount", () => {
  const p: Person = { key: "k", kind: "checkout", name: "Asha & Co", email: "a+b@example.com", phone: "9876543210", about: "Tips & Tricks", detail: "", at: ago(3), amount: 499, link: "https://pay.prodxstore.com/checkout/x?a=1&b=2" };
  const wa = new URL(whatsappLink(p)!);
  assert.equal(wa.pathname, "/919876543210");
  assert.equal(wa.searchParams.get("text"), message(p).text);
  assert.match(mailLink(p)!, /^mailto:a%2Bb%40example\.com\?subject=Your%20Tips%20%26%20Tricks%20order&body=/);
  for (const kind of ["checkout", "balance", "app_checkout", "low_credits", "renewal", "lead"] as const) {
    const t = message({ ...p, kind }).text;
    assert.match(t, /^Hi Asha,/); assert.doesNotMatch(t, /discount|% off|undefined|null/i);
  }
  assert.equal(whatsappLink({ ...p, phone: null }), null); assert.equal(mailLink({ ...p, email: null }), null);
});
