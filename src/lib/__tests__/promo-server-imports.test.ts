// Static guards for Promo Studio (design §5 and §11 "Grep/CI test"):
//  - no file under src/routes or src/components imports the new server-only provider helpers or
//    Promo Studio *.server modules.
//  - the provider helpers are imported only by the paid image handler
//    src/lib/providers/image-request.server.ts (type-only, or dynamic after auth + chargeCredits)
//    and by src/lib/promo-studio/**.
//  - that handler is itself loaded only by dynamic import, from the generate-image route and the
//    HQ marketing media server module.
//  - Promo Studio code never touches user credits.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const SRC = join(ROOT, "src");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|js|jsx|mts)$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(ROOT, p).split(sep).join("/");

/** Every module specifier in a file: static imports/exports, dynamic import(), require(). */
function imports(src: string): Array<{ spec: string; typeOnly: boolean; dynamic: boolean }> {
  const out: Array<{ spec: string; typeOnly: boolean; dynamic: boolean }> = [];
  const stat = /(?:^|[\n;])\s*(import|export)\s+(type\s+)?(?:[^'"`;]*?\sfrom\s+)?["']([^"']+)["']/g;
  for (const m of src.matchAll(stat)) out.push({ spec: m[3], typeOnly: !!m[2], dynamic: false });
  for (const m of src.matchAll(/\b(?:import|require)\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g))
    out.push({ spec: m[1], typeOnly: false, dynamic: true });
  return out;
}

const PROVIDER_HELPER = /(^|\/)providers\/(fal-image|openrouter-json)\.server(\.ts)?$/;
const PROMO_SERVER = /(^|\/)promo-studio\/[^/]+\.server(\.ts)?$/;
const IMAGE_HANDLER_SPEC = /(^|\/)providers\/image-request\.server(\.ts)?$/;
const IMAGE_HANDLER = "src/lib/providers/image-request.server.ts";
const IMAGE_HANDLER_USERS = ["src/lib/hq/marketing-media.server.ts", "src/routes/api/generate-image.ts"];

const files = walk(SRC).filter((f) => !rel(f).includes("/__tests__/"));

describe("server-only Promo Studio / provider modules", () => {
  it("are not imported by src/routes or src/components", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const r = rel(f);
      if (!r.startsWith("src/routes/") && !r.startsWith("src/components/")) continue;
      for (const imp of imports(readFileSync(f, "utf8"))) {
        if (PROVIDER_HELPER.test(imp.spec) || PROMO_SERVER.test(imp.spec)) offenders.push(`${r} → ${imp.spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the guard sees the image handler's imports (so it isn't vacuous)", () => {
    const src = readFileSync(join(ROOT, IMAGE_HANDLER), "utf8");
    const found = imports(src).filter((i) => PROVIDER_HELPER.test(i.spec));
    expect(found.map((i) => (i.typeOnly ? "type" : i.dynamic ? "dynamic" : "static")).sort()).toEqual([
      "dynamic",
      "type",
    ]);
    expect(src).not.toContain("https://fal.run/");
  });

  it("the image handler checks the user, then charges credits, then loads the provider", () => {
    const src = readFileSync(join(ROOT, IMAGE_HANDLER), "utf8");
    const steps = ["if (!userId) return unauthorized()", "await chargeCredits(", 'await import("@/lib/providers/fal-image.server")'];
    const at = steps.map((step) => src.indexOf(step));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((x, y) => x - y));
  });

  it("the image handler is loaded only by dynamic import, from the two server modules that need it", () => {
    const users: string[] = [];
    for (const f of files) {
      for (const imp of imports(readFileSync(f, "utf8"))) {
        if (!IMAGE_HANDLER_SPEC.test(imp.spec)) continue;
        users.push(imp.dynamic ? rel(f) : `${rel(f)} (not dynamic)`);
      }
    }
    expect(users.sort()).toEqual(IMAGE_HANDLER_USERS);
  });

  it("provider helpers are imported only by the image handler and src/lib/promo-studio/**", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const r = rel(f);
      if (r === IMAGE_HANDLER || r.startsWith("src/lib/promo-studio/")) continue;
      for (const imp of imports(readFileSync(f, "utf8"))) {
        if (PROVIDER_HELPER.test(imp.spec)) offenders.push(`${r} → ${imp.spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("Promo Studio code never touches user credits", () => {
    const promo = files.filter((f) => {
      const r = rel(f);
      return (
        r.startsWith("src/lib/promo-studio/") ||
        r === "src/lib/promo-studio.functions.ts" ||
        r.startsWith("src/lib/providers/fal-image.server") ||
        r.startsWith("src/lib/providers/openrouter-json.server")
      );
    });
    expect(promo.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const f of promo) {
      const src = readFileSync(f, "utf8");
      for (const imp of imports(src)) {
        if (/credits-guard|credit-refund|\/api\//.test(imp.spec)) offenders.push(`${rel(f)} imports ${imp.spec}`);
      }
      for (const word of ["chargeCredits", "reserve_credits", "credit_ledger", "refund_credits", "/api/generate"]) {
        if (src.includes(word)) offenders.push(`${rel(f)} mentions ${word}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("Promo Studio code never writes content_plan_items (H8)", () => {
    const offenders = files
      .filter((f) => rel(f).startsWith("src/lib/promo-studio/") || rel(f) === "src/lib/promo-studio.functions.ts")
      .filter((f) => /content_plan_items["'`]\s*\)\s*\.\s*(insert|update|upsert|delete)/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
