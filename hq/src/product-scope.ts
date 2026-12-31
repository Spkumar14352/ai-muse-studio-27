// The product selector. Store pages list the real catalogue (pxs_products, the table prodxstore.com reads).
// Marketing pages list the products that have a marketing brief, some of which aren't sold in the store.
import { PRODUCTS, type ProductKey } from "./marketing-profile.ts";
import type { IconName } from "./icons";

/** "all", a store product id, or a marketing product key. */
export type Scope = string;
export type StoreProductRef = { id: string; name: string; is_active: boolean; show_in_store: boolean; coming_soon?: boolean; category?: string | null };
export type SalesFilter = { kind: "all" } | { kind: "business"; id: string } | { kind: "product"; id: string; name: string };

const STORE_NAME: Record<ProductKey, RegExp> = {
  creatorflow: /creatorflow/i, shubhodayam: /shubhoday/i, "prodx-split": /prodx split/i, "ai-blueprint": /automation blueprint/i,
};
export const PRODUCT_KEYS = Object.keys(PRODUCTS) as ProductKey[];
const isKey = (v: string): v is ProductKey => Object.hasOwn(PRODUCTS, v);
const keyOf = (p: StoreProductRef) => PRODUCT_KEYS.find((k) => STORE_NAME[k].test(p.name));

/** The chosen product on store pages; undefined means all products. */
export function storeProduct(scope: Scope, store: StoreProductRef[]): StoreProductRef | undefined {
  return store.find((p) => p.id === scope) ?? (isKey(scope) ? store.find((p) => STORE_NAME[scope].test(p.name)) : undefined);
}
/** The chosen product on marketing pages. Products without a brief show everything. */
export function marketingScope(scope: Scope, store: StoreProductRef[]): "all" | ProductKey {
  if (isKey(scope)) return scope;
  const p = store.find((x) => x.id === scope);
  return (p && keyOf(p)) ?? "all";
}
/** Where a product's sales are recorded. CreatorFlow AI sells through its own app, so its business ledger is the source. */
export function salesFilter(p: StoreProductRef | undefined): SalesFilter {
  if (!p) return { kind: "all" };
  return keyOf(p) === "creatorflow" ? { kind: "business", id: "creatorflow" } : { kind: "product", id: p.id, name: p.name };
}
export const businessArg = (f: SalesFilter) => (f.kind === "business" ? f.id : null);
export const productArg = (f: SalesFilter) => (f.kind === "product" ? f.id : null);

/** Same rule as prodxstore.com: a product is listed only when it is active and set to show. */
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
