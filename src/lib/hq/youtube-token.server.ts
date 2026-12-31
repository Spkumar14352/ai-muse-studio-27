// Google access tokens last about an hour, so an expired one does not mean the owner must reconnect:
// a stored refresh token renews it. These helpers are for HQ's connection status and read-only check only.
// Scheduling and publishing keep the stricter storedStatus() rule.
import { storedStatus } from "./social-account-probe.server.ts";

type Row = {
  platform: string; status: string; account_id: string | null; expires_at: string | null;
  refresh_token_encrypted: string | null; refresh_iv: string | null;
};

/** What HQ shows: "renewable" when only the short-lived token expired and YouTube can renew it. */
export function connectionStatus(row: Row, now = Date.now()): "reconnect" | "unverified" | "renewable" {
  const strict = storedStatus(row, now);
  if (strict !== "reconnect" || row.platform !== "youtube") return strict;
  const onlyExpired = !!row.account_id && row.status === "connected" && !!row.expires_at && Number.isFinite(Date.parse(row.expires_at));
  return onlyExpired && row.refresh_token_encrypted && row.refresh_iv ? "renewable" : "reconnect";
}

/** Ask Google for a fresh access token, held in memory for one check. Nothing is stored. */
export async function renewAccessToken(
  input: { refreshToken: string; clientId: string; clientSecret: string }, fetcher: typeof fetch = fetch,
): Promise<{ token: string } | { failed: "revoked" | "unavailable" }> {
  try {
    const res = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: input.refreshToken, client_id: input.clientId, client_secret: input.clientSecret }),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: unknown; error?: unknown };
    if (res.ok && typeof body.access_token === "string" && body.access_token) return { token: body.access_token };
    // Only invalid_grant means the owner's permission is gone; anything else is our setup or Google being down.
    return { failed: body.error === "invalid_grant" ? "revoked" : "unavailable" };
  } catch {
    return { failed: "unavailable" };
  }
}
