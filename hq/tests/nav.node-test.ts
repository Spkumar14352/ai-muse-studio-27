import test from "node:test";
import assert from "node:assert/strict";
import { HOME, MODULES, pathOf, routeFrom } from "../src/nav.ts";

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
