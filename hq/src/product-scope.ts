// The product selector. One choice filters every page that can be split by product, and pages say so when
// a product has no sales source yet instead of showing ₹0.
import { PRODUCTS, type ProductKey } from "./marketing-profile.ts";
import type { IconName } from "./icons";

export type Scope = "all" | ProductKey;
export type StoreProductRef = { id: string; name: string; is_active: boolean; show_in_store: boolean };
export type SalesFilter = { kind: "all" } | { kind: "business"; id: string } | { kind: "product"; id: string; name: string } | { kind: "none" };

export const PRODUCT_META: Record<ProductKey, { type: string; icon: IconName; color: string; storeName: RegExp }> = {
  "ai-blueprint": { type: "Digital product", icon: "book", color: "#6366f1", storeName: /automation blueprint/i },
  shubhodayam: { type: "Mobile app", icon: "sunrise", color: "#b7892b", storeName: /shubhoday/i },
  "prodx-split": { type: "Expense management", icon: "wallet", color: "#7c5fd3", storeName: /prodx split/i },
  creatorflow: { type: "AI marketing platform", icon: "film", color: "#2f8f7f", storeName: /creatorflow/i },
};
export const PRODUCT_KEYS: ProductKey[] = ["ai-blueprint", "shubhodayam", "prodx-split", "creatorflow"];
export const isScope = (v: unknown): v is Scope => v === "all" || (typeof v === "string" && Object.hasOwn(PRODUCTS, v));

/** Where a product's sales are recorded. */
export function salesFilter(scope: Scope, store: StoreProductRef[]): SalesFilter {
  if (scope === "all") return { kind: "all" };
  // CreatorFlow AI sells through its own app, so its business ledger is the source.
  if (scope === "creatorflow") return { kind: "business", id: "creatorflow" };
  const p = store.find((x) => PRODUCT_META[scope].storeName.test(x.name));
  return p ? { kind: "product", id: p.id, name: p.name } : { kind: "none" };
}
export const businessArg = (f: SalesFilter) => (f.kind === "business" ? f.id : null);
export const productArg = (f: SalesFilter) => (f.kind === "product" ? f.id : null);
