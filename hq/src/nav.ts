// HQ's module map. The sidebar, page tabs, phone menu, command menu and URLs all come from this one list.
import type { IconName } from "./icons";

export type PageDef = {
  id: string; label: string; icon: IconName;
  /** Shows the 7/30/90 day switch. */ days?: true;
  /** Responds to the product selector. */ product?: true;
  words?: string;
};
export type ModuleDef = { id: string; label: string; icon: IconName; pages: PageDef[] };
export type Route = { module: string; page: string };

export const MODULES: ModuleDef[] = [
  { id: "overview", label: "Overview", icon: "dashboard", pages: [
    { id: "executive", label: "Executive dashboard", icon: "dashboard", days: true, product: true, words: "home revenue orders" },
    { id: "summary", label: "Daily summary", icon: "calendar", words: "today yesterday report" },
  ] },
  { id: "commerce", label: "Commerce", icon: "store", pages: [
    { id: "revenue", label: "Revenue", icon: "profit", product: true, words: "portfolio transactions costs ad spend businesses ledger" },
    { id: "payments", label: "Payments", icon: "card", days: true, product: true, words: "sales invoice razorpay" },
    { id: "orders", label: "Orders", icon: "orders", product: true },
    { id: "products", label: "Products", icon: "product", product: true },
    { id: "registry", label: "Product center", icon: "portfolio", words: "applications ecosystem registry" },
    { id: "customers", label: "Customers", icon: "users", product: true },
    { id: "followups", label: "Follow-ups", icon: "whatsapp", days: true, words: "leads churn abandoned checkout whatsapp email credits" },
    { id: "delivery", label: "Delivery", icon: "delivery", product: true, words: "download email" },
    { id: "reviews", label: "Reviews", icon: "star" },
    { id: "messages", label: "Messages", icon: "message" },
    { id: "subscribers", label: "Subscribers", icon: "mail", words: "newsletter" },
    { id: "offer", label: "Offer banner", icon: "banner" },
  ] },
  { id: "marketing", label: "Marketing", icon: "marketing", pages: [
    { id: "command", label: "Command center", icon: "marketing" },
    { id: "campaigns", label: "Campaigns", icon: "brief", product: true, words: "brief research budget pilot" },
    { id: "studio", label: "Creative studio", icon: "film", product: true, words: "storyboard hook reel" },
    { id: "reels", label: "Reel production", icon: "studio", words: "render video" },
  ] },
  { id: "publishing", label: "Publishing", icon: "send", pages: [
    { id: "approvals", label: "Approvals", icon: "approve", words: "review reel" },
    { id: "calendar", label: "Content calendar", icon: "calendar", product: true },
    { id: "queue", label: "Publishing queue", icon: "clock", words: "schedule dry run" },
    { id: "social", label: "Social accounts", icon: "plug", words: "youtube instagram facebook connect" },
  ] },
  { id: "analytics", label: "Analytics", icon: "analytics", pages: [
    { id: "sales", label: "CreatorFlow sales", icon: "bars", days: true, words: "profit ai cost features" },
    { id: "marketing", label: "Marketing performance", icon: "analytics", product: true, words: "views likes" },
    { id: "conversions", label: "Conversions", icon: "funnel", days: true, words: "funnel sources utm campaign" },
  ] },
  { id: "automation", label: "Automation", icon: "workflow", pages: [
    { id: "workflows", label: "Workflows", icon: "workflow" },
    { id: "jobs", label: "Scheduled jobs", icon: "clock", words: "cron" },
    { id: "reports", label: "Daily reports", icon: "reports", words: "telegram alerts recipients" },
  ] },
  { id: "system", label: "System", icon: "settings", pages: [
    { id: "health", label: "System health", icon: "gauge", days: true, words: "failures webhooks errors support" },
    { id: "integrations", label: "Integrations", icon: "plug", words: "razorpay telegram setup" },
    { id: "audit", label: "Audit log", icon: "history", words: "events webhooks" },
    { id: "settings", label: "Settings", icon: "settings", words: "theme account" },
  ] },
];

export const HOME: Route = { module: "overview", page: "executive" };
export const pathOf = (r: Route) => (r.module === HOME.module && r.page === HOME.page ? "/" : `/${r.module}/${r.page}`);
export const moduleOf = (id: string) => MODULES.find((m) => m.id === id);
export const pageOf = (r: Route) => moduleOf(r.module)?.pages.find((p) => p.id === r.page);

const OLD_STORE_TABS: Record<string, string> = { sales: "payments" };

/** Route for a URL. Bookmarks from before HQ 2.0 (/store?tab=…, /portfolio, /reports, /marketing, /?view=…) still work. */
export function routeFrom(pathname: string, search = ""): Route {
  const [m = "", p = ""] = pathname.split("/").filter(Boolean);
  const q = new URLSearchParams(search);
  if (m === "store") {
    const tab = q.get("tab") ?? "sales";
    const page = OLD_STORE_TABS[tab] ?? tab;
    return pageOf({ module: "commerce", page }) ? { module: "commerce", page } : { module: "commerce", page: "payments" };
  }
  if (m === "portfolio") return { module: "commerce", page: "revenue" };
  if (m === "reports") return { module: "automation", page: "reports" };
  if (!m) {
    const view = q.get("view");
    return view === "customers" ? { module: "commerce", page: "followups" } : view === "health" ? { module: "system", page: "health" } : HOME;
  }
  const mod = moduleOf(m);
  if (!mod) return HOME;
  return { module: m, page: mod.pages.some((x) => x.id === p) ? p : mod.pages[0].id };
}

