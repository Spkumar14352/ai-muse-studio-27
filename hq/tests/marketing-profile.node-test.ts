import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS, template, parseProfile, matchingProduct, reviewIssues, mergeProfile, readProfile, preserveProfile } from "../src/marketing-profile.ts";
const catalog = { businesses: [{ id: "a", name: "A", status: "active" }, { id: "b", name: "B", status: "paused" }, { id: "c", name: "C", status: "active" }], products: [{ id: "store", name: "Book", businessId: "a" }] };
const complete = { ...template("shubhodayam"), businessId: "a", release: "closed_beta" as const, goal: "beta_recruitment" as const, audience: "Telugu families", facts: "Fixture facts", cta: "Join the test", destination: "https://example.com/test" };
test("four distinct product templates never assume release or facts", () => {
  assert.equal(Object.keys(PRODUCTS).length, 4);
  for (const key of Object.keys(PRODUCTS) as (keyof typeof PRODUCTS)[]) {
    const p = template(key); assert.equal(p.productKey, key); assert.equal(p.release, "unknown"); assert.equal(p.facts, "");
    assert.deepEqual(parseProfile(p), p);
  }
});
test("reject malformed profiles, hidden fields ignored", () => {
  for (const p of [null, [], { ...complete, version: 2 }, { ...complete, productKey: "constructor" }, { ...complete, release: "real" }, { ...complete, facts: 12 }, { ...complete, facts: "a".repeat(4001) }]) assert.equal(parseProfile(p), null);
  assert.deepEqual(parseProfile({ ...complete, isApproved: true }), complete);
});
test("HTTPS only, no embedded credentials, invalid URLs rejected", () => {
  for (const destination of ["http://example.com", "javascript:alert(1)", "https://u:p@example.com", "not-url"]) assert.equal(parseProfile({ ...complete, destination }), null);
  assert.equal(parseProfile(complete)?.destination, complete.destination);
});
test("mappings reject missing, paused or cross-business selections", () => {
  assert.equal(matchingProduct(complete, catalog), null);
  assert.ok(matchingProduct({ ...complete, businessId: "b" }, catalog));
  assert.ok(matchingProduct({ ...complete, businessId: "missing" }, catalog));
  assert.ok(matchingProduct({ ...complete, businessId: "c", storeProductId: "store" }, catalog));
  assert.equal(matchingProduct({ ...complete, storeProductId: "store" }, catalog), null);
});
test("incomplete drafts stay not ready, closed beta cannot purchase", () => {
  assert.ok(reviewIssues(template("prodx-split"), catalog).length);
  assert.ok(reviewIssues({ ...complete, goal: "purchase" }, catalog).length);
  assert.ok(reviewIssues({ ...complete, release: "preview", goal: "signup" }, catalog).length);
  assert.deepEqual(reviewIssues(complete, catalog), []);
});
test("book requires actual store product", () => {
  const p = { ...complete, productKey: "ai-blueprint" as const, release: "live" as const, goal: "purchase" as const };
  assert.ok(reviewIssues(p, catalog).length);
  assert.deepEqual(reviewIssues({ ...p, storeProductId: "store" }, catalog), []);
});
test("metadata merge preserves brand styles and media, stale editor cannot erase profile", () => {
  const existing = { referenceImages: ["owned-image"], tagline: "Brand" };
  const merged = mergeProfile(existing, complete);
  assert.deepEqual(merged.referenceImages, existing.referenceImages);
  assert.equal(merged.tagline, "Brand"); assert.deepEqual(readProfile(merged), complete);
  const edited = preserveProfile({ tagline: "Updated", hqMarketingProfile: template("creatorflow") }, merged);
  assert.equal(edited.tagline, "Updated"); assert.deepEqual(readProfile(edited), complete);
  assert.equal(readProfile(preserveProfile({ hqMarketingProfile: complete }, null)), null);
});
