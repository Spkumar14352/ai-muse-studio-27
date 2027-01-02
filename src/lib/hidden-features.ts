/**
 * Pages temporarily hidden from users (code kept so they can come back).
 * Hidden pages disappear from the sidebar, command palette and dashboard
 * shortcuts, and opening them by URL redirects to the dashboard.
 *
 * To bring a page back: remove its path from this list.
 *
 *   /marketplace  — no items to sell yet
 *   /agents       — thin wrapper over the same text AI as AI Strategy
 *   /series, /tools — coming soon, nothing to use yet
 */
export const HIDDEN_PATHS: readonly string[] = [
  "/marketplace",
  "/agents",
  "/series",
  "/tools",
];

/**
 * Pages left out of the menus for users but still open by direct link, and
 * always in the menus for admins. Auto DM is here until launch: admins set it
 * up and test it, and a shared link shows everyone else the waitlist.
 * At launch, remove "/auto-dm" here and its `soon` badge in app-shell.tsx.
 */
export const MENU_ADMIN_ONLY_PATHS: readonly string[] = ["/auto-dm"];

export function isMenuHidden(path: string, isAdmin: boolean): boolean {
  return isHiddenPath(path) || (!isAdmin && MENU_ADMIN_ONLY_PATHS.includes(path));
}

/**
 * Connected Accounts (/connections) shows in the sidebar only once an admin
 * has set up at least one social app (Admin → Social Publishing). Admins
 * always see it. The page itself stays reachable and explains what's missing.
 */
export const CONNECTIONS_PATH = "/connections";

export function isHiddenPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return HIDDEN_PATHS.some((h) => p === h || p.startsWith(`${h}/`));
}
