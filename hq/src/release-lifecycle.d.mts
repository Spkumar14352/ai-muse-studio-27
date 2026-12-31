export const RELEASE_MODES: Readonly<Record<"coming_soon"|"early_access"|"closed_beta"|"launch_app"|"download_app"|"external_plans", string>>;
export type ReleaseMode = keyof typeof RELEASE_MODES;
export type ReleaseRow = { coming_soon?: boolean; cta_text?: string | null; external_checkout_url?: string | null; landing_url?: string | null; is_active?: boolean; show_in_store?: boolean; currency?: string | null; slug?: string; sales_enabled?: boolean | null; plans?: unknown[] };
export function publicHttps(value: unknown): string | null;
export function managedActionUrl(value: unknown): string | null;
export function releaseMode(row: ReleaseRow): ReleaseMode | "legacy";
export function releasePatch(mode: ReleaseMode, actionUrl: unknown): {coming_soon:true;cta_text:string;external_checkout_url:string|null};
export function listingAction(row: ReleaseRow, checkoutBase?:string): { mode: ReleaseMode|"legacy"; label: string; url:string|null;commercial:boolean };

export function hiddenAppDraft(key:string,name:string,website:string|null): {name:string;slug:string;category:string;landing_url:string|null;currency:string;price_paise:number;billing_period:string;is_active:boolean;show_in_store:boolean;featured:boolean;sales_enabled:boolean;coming_soon:true;cta_text:string;external_checkout_url:string|null;display_order:number};
