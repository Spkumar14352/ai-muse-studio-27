// M1: owner-confirmed draft, not a publishing authorization.
export const PRODUCTS = {
  creatorflow: "CreatorFlow AI",
  shubhodayam: "Shubhodayam",
  "prodx-split": "ProdX Split",
  "ai-blueprint": "The AI Business Automation Blueprint",
} as const;
export type ProductKey = keyof typeof PRODUCTS;
export const RELEASES = ["unknown", "preview", "closed_beta", "live"] as const;
export const GOALS = ["awareness", "early_access", "beta_recruitment", "signup", "purchase"] as const;
export type Profile = {
  version: 1; productKey: ProductKey; businessId: string; storeProductId: string | null;
  release: typeof RELEASES[number]; goal: typeof GOALS[number]; language: "en" | "te";
  audience: string; facts: string; cta: string; destination: string;
};
export type Business = { id: string; name: string; status: string };
export type StoreProduct = { id: string; name: string; businessId: string };
export type Kit = { id: string; name: string; updated_at: string; profile: Profile | null; primary_color: string | null; secondary_color: string | null; referenceCount: number };
export type Catalog = { businesses: Business[]; products: StoreProduct[]; kits: Kit[] };
export const PROFILE_KEY = "hqMarketingProfile";
export function template(productKey: ProductKey): Profile {
  return { version: 1, productKey, businessId: "", storeProductId: null, release: "unknown",
    goal: "awareness", language: "en", audience: "", facts: "", cta: "", destination: "" };
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function parseProfile(value: unknown): Profile | null {
  const p = object(value);
  if (p.version !== 1 || typeof p.productKey !== "string" || !Object.hasOwn(PRODUCTS, p.productKey)
    || !(RELEASES as readonly unknown[]).includes(p.release) || !(GOALS as readonly unknown[]).includes(p.goal)
    || (p.language !== "en" && p.language !== "te")) return null;
  const limits = { businessId: 100, audience: 500, facts: 4000, cta: 120, destination: 1000 } as const;
  for (const [key, max] of Object.entries(limits)) {
    const field = p[key];
    if (typeof field !== "string" || field.length > max) return null;
  }
  if (p.storeProductId !== null && (typeof p.storeProductId !== "string" || !p.storeProductId || p.storeProductId.length > 100)) return null;
  const destination = (p.destination as string).trim();
  if (destination) {
    try { const u = new URL(destination); if (u.protocol !== "https:" || u.username || u.password) return null; }
    catch { return null; }
  }
  return {
    version: 1, productKey: p.productKey as ProductKey, businessId: (p.businessId as string).trim(),
    storeProductId: p.storeProductId as string | null, release: p.release as Profile["release"],
    goal: p.goal as Profile["goal"], language: p.language, audience: (p.audience as string).trim(),
    facts: (p.facts as string).trim(), cta: (p.cta as string).trim(), destination,
  };
}
export function matchingProduct(p: Profile, catalog: Pick<Catalog, "businesses" | "products">): string | null {
  if (!catalog.businesses.some(b => b.id === p.businessId && b.status === "active")) return "Select an active business.";
  if (p.storeProductId && !catalog.products.some(s => s.id === p.storeProductId && s.businessId === p.businessId))
    return "Store product is not mapped to the selected business.";
  return null;
}
export function reviewIssues(p: Profile, catalog: Pick<Catalog, "businesses" | "products">): string[] {
  const issues: string[] = [];
  const mapping = matchingProduct(p, catalog);
  if (mapping) issues.push(mapping);
  if (p.productKey === "ai-blueprint" && !p.storeProductId) issues.push("Choose the actual Store product.");
  if (p.release === "unknown") issues.push("Confirm release status.");
  if (p.release === "preview" && !["awareness", "early_access"].includes(p.goal)) issues.push("Preview products cannot use this campaign goal.");
  if (p.release === "closed_beta" && !["awareness", "beta_recruitment"].includes(p.goal)) issues.push("Closed beta products cannot use this campaign goal.");
  if (!p.audience.trim()) issues.push("Confirm target audience.");
  if (!p.facts.trim()) issues.push("Add verified product facts.");
  if (!p.cta.trim() || !p.destination.trim()) issues.push("Add CTA and HTTPS destination.");
  if (!parseProfile(p)) issues.push("Correct invalid fields.");
  return issues;
}
export function readProfile(metadata: unknown): Profile | null { return parseProfile(object(metadata)[PROFILE_KEY]); }
export function mergeProfile(metadata: unknown, p: Profile): Record<string, unknown> { return { ...object(metadata), [PROFILE_KEY]: p }; }
export function preserveProfile(incoming: unknown, current: unknown): Record<string, unknown> {
  const next = { ...object(incoming) };
  delete next[PROFILE_KEY];
  if (Object.hasOwn(object(current), PROFILE_KEY)) next[PROFILE_KEY] = object(current)[PROFILE_KEY];
  return next;
}
