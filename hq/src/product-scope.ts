// Store UUIDs are the commerce identity. Canonical application keys are separate.
// NEVER infer identity from mutable names or fall back to "all" for an unknown scope.
import { PRODUCTS, type ProductKey } from "./marketing-profile.ts";
import type { IconName } from "./icons";

export type Scope = string;
export type StoreProductRef = {
  id: string; name: string; slug: string; is_active: boolean; show_in_store: boolean;
  coming_soon?: boolean; category?: string | null; landing_url?: string | null;
  external_checkout_url?: string | null; currency?: string | null; cta_text?: string | null; sales_enabled?: boolean | null; updated_at?: string | null; featured?: boolean;
};
export type SalesFilter = { kind: "all" } | { kind: "business"; id: string } |
  { kind: "product"; id: string; name: string } | { kind: "unavailable"; reason: string };
export type MarketingScope = "all" | ProductKey | "unavailable";
type AppIdentity = { key: string; name: string; website: string | null; marketing?: ProductKey; business?: string; slug?: string };
/** Verified deployment destinations from the ecosystem audit. A domain is NOT proof of launch or sales integration.
 * A canonical landing URL is an explicit catalogue field, not a name-based heuristic.
 * Only the Blueprint slug is confirmed in the checkout source; other slugs are not guessed. */
export const APPLICATIONS: readonly AppIdentity[] = [
  { key: "creatorflow", name: PRODUCTS.creatorflow, website: "https://creatorflowai.prodxstore.com", marketing: "creatorflow", business: "creatorflow" },
  { key: "shubhodayam", name: PRODUCTS.shubhodayam, website: "https://shubhodayam.prodxstore.com", marketing: "shubhodayam" },
  { key: "prodx-split", name: PRODUCTS["prodx-split"], website: null, marketing: "prodx-split" },
  { key: "ai-blueprint", name: PRODUCTS["ai-blueprint"], website: "https://ai-business-automation.prodxstore.com", marketing: "ai-blueprint", slug: "ai-business-automation-blueprint" },
  { key: "first-job", name: "First Job with AI", website: "https://firstjob.prodxstore.com" },
  { key: "mega-prompts", name: "Mega Prompts Pack", website: "https://megaprompt.prodxstore.com" },
  { key: "prompts-pack", name: "AI Prompts Pack", website: "https://promptspack.prodxstore.com" },
  { key: "meta-ads", name: "Meta Ads Launch Kit", website: "https://metads.prodxstore.com" },
  { key: "kids-learning", name: "Kids Learning Craft", website: "https://kids.prodxstore.com" },
  { key: "kids-stories", name: "Kids Stories", website: "https://kidsstories.prodxstore.com" },
  { key: "prodxmart-autopilot", name: "ProdXMart Autopilot", website: "https://prodxmart-autopilot.vercel.app" },
];
export function safeWebsite(value: string | null | undefined): string | null {
  try { const u = new URL(value ?? ""); return u.protocol === "https:" && !u.username && !u.password ? u.href : null; }
  catch { return null; }
}
const canonical = (value: string | null | undefined) => {
  const safe = safeWebsite(value); if (!safe) return null;
  const url = new URL(safe);
  // Only exact canonical root links qualify; arbitrary paths, query strings and host suffixes do not.
  return url.pathname === "/" && !url.search && !url.hash ? url.origin : null;
};
const candidates = (row: StoreProductRef) => APPLICATIONS.filter(a =>
  (row.slug === "ecosystem-" + a.key) || (a.slug && a.slug === row.slug) || (a.website && canonical(row.landing_url) === a.website));
function linkedApp(row: StoreProductRef, store: StoreProductRef[]): AppIdentity | undefined {
  const matches = candidates(row);
  if (matches.length !== 1) return;
  const app = matches[0];
  return store.filter(r => candidates(r).some(a => a.key === app.key)).length === 1 ? app : undefined;
}
export type RegistryEntry = {
  id: Scope; name: string; store?: StoreProductRef; app?: AppIdentity;
  website: string | null; mapping: "linked" | "catalog-only" | "app-only" | "conflict";
};
export function productRegistry(store: StoreProductRef[]): RegistryEntry[] {
  const entries: RegistryEntry[] = store.map(row => {
    const app = linkedApp(row, store);
    return { id: row.id, name: row.name, store: row, app,
      website: safeWebsite(row.landing_url) ?? app?.website ?? null,
      mapping: app ? "linked" : candidates(row).length ? "conflict" : "catalog-only" };
  });
  for (const app of APPLICATIONS) if (!entries.some(e => e.app?.key === app.key)) {
    entries.push({ id: app.key, name: app.name, app, website: app.website,
      mapping: store.some(row => candidates(row).some(a => a.key === app.key)) ? "conflict" : "app-only" });
  }
  return entries;
}
export function resolveProduct(scope: Scope, store: StoreProductRef[]): RegistryEntry | undefined {
  if (scope === "all") return;
  const entries = productRegistry(store);
  return entries.find(e => e.id === scope) ?? entries.find(e => e.app?.key === scope);
}
export const storeProduct = (scope: Scope, store: StoreProductRef[]) => resolveProduct(scope, store)?.store;
export function marketingScope(scope: Scope, store: StoreProductRef[]): MarketingScope {
  if (scope === "all") return "all";
  const entry = resolveProduct(scope, store);
  return entry?.mapping !== "conflict" ? entry?.app?.marketing ?? "unavailable" : "unavailable";
}
export function salesFilter(scope: Scope, store: StoreProductRef[], catalogReady = true): SalesFilter {
  if (scope === "all") return { kind: "all" };
  if (!catalogReady) return { kind: "unavailable", reason: "Catalogue unavailable. Refresh before viewing product revenue." };
  const entry = resolveProduct(scope, store);
  if (!entry) return { kind: "unavailable", reason: "This product is no longer in the registry." };
  if (entry.mapping === "conflict") return { kind: "unavailable", reason: "Product identity conflict. Review catalogue links before reporting." };
  if (entry.app?.business) return { kind: "business", id: entry.app.business };
  const p = entry.store;
  if (!p) return { kind: "unavailable", reason: "No sales source connected for this application." };
  const checkout = safeWebsite(p.external_checkout_url);
  if (p.coming_soon || (p.external_checkout_url && (!checkout || new URL(checkout).origin !== "https://pay.prodxstore.com")) || (p.currency && p.currency !== "INR")) {
    return { kind: "unavailable", reason: "No verified central sales source for this listing. External sales and release status need review." };
  }
  return { kind: "product", id: p.id, name: p.name };
}
export const businessArg = (f: SalesFilter) => (f.kind === "business" ? f.id : null);
export const productArg = (f: SalesFilter) => (f.kind === "product" ? f.id : null);
export const onWebsite = (p: StoreProductRef) => p.is_active && p.show_in_store;
export const PLACES = ["On prodxstore.com", "Not on the website", "Switched off"] as const;
export const placeOf = (p: StoreProductRef): typeof PLACES[number] => (onWebsite(p) ? PLACES[0] : p.is_active ? PLACES[1] : PLACES[2]);
const LOOKS: Array<[RegExp, IconName, string]> = [
  [/software/i, "film", "#2f8f7f"], [/prompt/i, "book", "#6366f1"], [/marketing/i, "bars", "#c2622d"], [/kids/i, "sunrise", "#b7892b"], [/business/i, "building", "#7c5fd3"],
];
export function lookOf(p: StoreProductRef): { icon: IconName; color: string } {
  const hit = LOOKS.find(([re]) => re.test(p.category ?? ""));
  return hit ? { icon: hit[1], color: hit[2] } : { icon: "product", color: "#64748b" };
}
