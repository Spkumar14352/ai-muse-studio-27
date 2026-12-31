// Read-only probes. No publishing endpoints, token refreshes or database writes.
export const SOCIAL_PLATFORMS = ["youtube", "instagram", "facebook"] as const;
export type SocialPlatform = typeof SOCIAL_PLATFORMS[number];
export const REQUIRED_SCOPES: Record<SocialPlatform, string[]> = {
  youtube: ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload"],
  instagram: ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"],
  facebook: ["pages_show_list", "pages_manage_posts", "pages_read_engagement"],
};
export function isSocialPlatform(value: unknown): value is SocialPlatform {
  return SOCIAL_PLATFORMS.some(p => p === value);
}
export function missingScopes(platform: SocialPlatform, scopes: readonly string[]) {
  return REQUIRED_SCOPES[platform].filter(s => !scopes.includes(s));
}
export function storedStatus(row: { status: string; expires_at: string | null; account_id: string | null }, now = Date.now()) {
  if (!row.account_id || row.status !== "connected") return "reconnect";
  if (row.expires_at && (!Number.isFinite(Date.parse(row.expires_at)) || Date.parse(row.expires_at) <= now + 60_000)) return "reconnect";
  return "unverified";
}
type Result = { status: "verified" | "identity-verified" | "reconnect" | "unknown"; message: string; missing: string[] };
type Json = { [key: string]: unknown };
const result = (status: Result["status"], message: string, missing: string[] = []): Result => ({ status, message, missing });
const object = (v: unknown): Json => v && typeof v === "object" ? v as Json : {};
const array = (v: unknown): Json[] => Array.isArray(v) ? v.map(object) : [];
export async function probeAccount(
  platform: SocialPlatform, accountId: string, accessToken: string,
  recordedScopes: string[], scopeSource: unknown, graph: string, fetcher: typeof fetch = fetch, strictYoutube = false,
): Promise<Result> {
  // Only fixed official endpoints. Never follow pagination URLs or redirects from an API response.
  const read = async (url: string) => {
    const response = await fetcher(url, { method: "GET", headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
    if (response.status === 401) throw new Error("auth");
    if (!response.ok) throw new Error("unavailable");
    return object(await response.json());
  };
  try {
    if (platform === "youtube") {
      const payload = await read("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&maxResults=50");
      if (!Array.isArray(payload.items)) return result("unknown", "Unexpected channel response");
      if (!array(payload.items).some(c => c.id === accountId)) return result(payload.nextPageToken ? "unknown" : "reconnect", "Selected channel was not found in the returned accounts");
      if (strictYoutube && (payload.nextPageToken || payload.items.length !== 1)) return result("unknown", "Token must identify exactly one approved YouTube channel.");
      // The channels endpoint proves read access, not upload authorization. Never claim upload verified.
      const missing = missingScopes(platform, recordedScopes);
      if (scopeSource !== "provider-response" || missing.length) {
        return result("identity-verified", "Channel verified; reconnect to record the actual grant. Upload permission is not live-tested.", missing);
      }
      return result("identity-verified", "Channel verified; required scopes were recorded at OAuth consent. Upload permission is not live-tested.");
    }
    const permissions = await read(graph + "/me/permissions?limit=100");
    if (!Array.isArray(permissions.data)) return result("unknown", "Permission response unavailable");
    const missing = missingScopes(platform, array(permissions.data).filter(p => p.status === "granted").map(p => String(p.permission)));
    if (missing.length) return result(object(permissions.paging).next ? "unknown" : "reconnect", "Required grants were not confirmed", missing);
    const fields = platform === "instagram" ? "id,tasks,instagram_business_account{id}" : "id,tasks";
    const pages = await read(graph + "/me/accounts?" + new URLSearchParams({ fields, limit: "100" }));
    if (!Array.isArray(pages.data)) return result("unknown", "Account response unavailable");
    const page = array(pages.data).find(p => platform === "facebook" ? p.id === accountId : object(p.instagram_business_account).id === accountId);
    if (!page) return result(object(pages.paging).next ? "unknown" : "reconnect", "Selected destination was not found in the returned Pages");
    if (!Array.isArray(page.tasks)) return result("unknown", "Page content access could not be confirmed");
    if (!page.tasks.some(t => t === "CREATE_CONTENT" || t === "MANAGE")) return result("reconnect", "Page content access was not granted");
    return result("verified", "Destination, current grants and Page content access confirmed. Publishing was not tested.");
  } catch (e) {
    return e instanceof Error && e.message === "auth"
      ? result("reconnect", "Provider rejected the token. Reconnect the account.")
      : result("unknown", "Provider verification unavailable. Try again later.");
  }
}

