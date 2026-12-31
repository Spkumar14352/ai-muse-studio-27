import test from "node:test";
import assert from "node:assert/strict";
import { marketingScope, onWebsite, placeOf, salesFilter, storeProduct, type StoreProductRef } from "../src/product-scope.ts";

const p = (id: string, name: string, is_active = true, show_in_store = true): StoreProductRef => ({ id, name, is_active, show_in_store });
const store = [p("1", "CreatorFlow AI"), p("2", "Mega AI Prompt Vault"), p("3", "The AI Business Automation Blueprint", true, false), p("4", "14,000+ Printable Worksheets", false, false)];

test("only active, listed products count as on the website", () => {
  assert.deepEqual(store.filter(onWebsite).map((x) => x.id), ["1", "2"]);
  assert.deepEqual(store.map(placeOf), ["On prodxstore.com", "On prodxstore.com", "Not on the website", "Switched off"]);
  assert.equal(placeOf(p("5", "x", false, true)), "Switched off");
});
test("a product that isn't in the store is never offered or filtered on store pages", () => {
  assert.equal(storeProduct("shubhodayam", store), undefined);
  assert.equal(storeProduct("prodx-split", store), undefined);
  assert.equal(storeProduct("deleted-id", store), undefined);
  assert.deepEqual(salesFilter(storeProduct("shubhodayam", store)), { kind: "all" });
});
test("a choice carries between store and marketing pages", () => {
  assert.equal(marketingScope("3", store), "ai-blueprint");
  assert.equal(storeProduct("ai-blueprint", store)?.id, "3");
  assert.equal(marketingScope("shubhodayam", store), "shubhodayam");
  assert.equal(marketingScope("2", store), "all");
});
test("sales come from the right ledger", () => {
  assert.deepEqual(salesFilter(store[0]), { kind: "business", id: "creatorflow" });
  assert.deepEqual(salesFilter(store[1]), { kind: "product", id: "2", name: "Mega AI Prompt Vault" });
});
