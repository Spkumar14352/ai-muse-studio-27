import test from "node:test";
import assert from "node:assert/strict";
import { HOME, MODULES, pathOf, routeFrom } from "../src/nav.ts";
import { salesFilter } from "../src/product-scope.ts";

test("every page has its own URL that opens it again", () => {
  const paths = MODULES.flatMap((m) => m.pages.map((p) => pathOf({ module: m.id, page: p.id })));
  assert.equal(new Set(paths).size, paths.length);
  for (const m of MODULES) for (const p of m.pages) assert.deepEqual(routeFrom(pathOf({ module: m.id, page: p.id })), { module: m.id, page: p.id });
});
test("old HQ bookmarks still open the right page", () => {
  const to = (p: string, q = "") => pathOf(routeFrom(p, q));
  assert.equal(to("/store"), "/commerce/payments");
  assert.equal(to("/store", "?tab=orders"), "/commerce/orders");
  assert.equal(to("/store", "?tab=nope"), "/commerce/payments");
  assert.equal(to("/portfolio"), "/commerce/revenue");
  assert.equal(to("/reports"), "/automation/reports");
  assert.equal(to("/marketing"), "/marketing/command");
  assert.equal(to("/", "?view=customers"), "/commerce/followups");
  assert.equal(to("/", "?view=health"), "/system/health");
  assert.deepEqual(routeFrom("/unknown/page"), HOME);
  assert.equal(to("/commerce/unknown"), "/commerce/revenue");
});
test("a product without a sales source is never treated as zero sales", () => {
  const store = [{ id: "p1", name: "The AI Business Automation Blueprint", is_active: true, show_in_store: true }];
  assert.deepEqual(salesFilter("all", store), { kind: "all" });
  assert.deepEqual(salesFilter("creatorflow", store), { kind: "business", id: "creatorflow" });
  assert.deepEqual(salesFilter("ai-blueprint", store), { kind: "product", id: "p1", name: store[0].name });
  assert.deepEqual(salesFilter("ai-blueprint", []), { kind: "none" });
  assert.deepEqual(salesFilter("shubhodayam", store), { kind: "none" });
});
