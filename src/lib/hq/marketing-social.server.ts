import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { GRAPH, PLATFORM_TO_PROVIDER } from "@/lib/oauth-providers.server";
import { decryptSecret } from "@/lib/oauth-crypto.server";
import { SOCIAL_PLATFORMS, isSocialPlatform, storedStatus, missingScopes, probeAccount } from "./social-account-probe.server";

export async function marketingSocial(db: SupabaseClient<Database>, userId: string, body: Record<string, unknown>) {
  const fail = (error: string, status = 400) => ({ body: { ok: false, error }, status });
  const ok = (payload: object) => ({ body: { ok: true, ...payload }, status: 200 });
  const providers = await db.from("oauth_provider_configs")
    .select("provider,enabled,client_id,client_secret_encrypted,client_secret_iv").in("provider", ["google", "meta"]);
  if (providers.error) return fail("Provider configuration unavailable", 503);
  const configured = (platform: typeof SOCIAL_PLATFORMS[number]) => {
    const p = providers.data?.find(c => c.provider === PLATFORM_TO_PROVIDER[platform]);
    return Boolean(p?.enabled && p.client_id && p.client_secret_encrypted && p.client_secret_iv && (process.env.OAUTH_TOKEN_ENCRYPTION_KEY?.length ?? 0) >= 32);
  };
  if (body.action === "social-list") {
    const { data, error } = await db.from("platform_connections")
      .select("id,platform,account_id,account_label,status,expires_at,scopes,metadata")
      .eq("user_id", userId).in("platform", [...SOCIAL_PLATFORMS]).order("created_at", { ascending: false });
    if (error) return fail("Connection list unavailable", 503);
    return ok({
      providers: SOCIAL_PLATFORMS.map(platform => ({ platform, configured: configured(platform) })),
      accounts: (data ?? []).flatMap(row => {
        if (!isSocialPlatform(row.platform)) return [];
        const meta = row.metadata as { scope_source?: string } | null;
        return [{ id: row.id, platform: row.platform, label: row.account_label ?? "Unnamed account", expiresAt: row.expires_at,
          status: storedStatus(row), missing: missingScopes(row.platform, row.scopes ?? []),
          scopeRecorded: meta?.scope_source === "provider-response" }];
      }),
    });
  }
  if (body.action !== "social-verify" || typeof body.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)) return fail("Invalid account");
  const { data: row, error } = await db.from("platform_connections")
    .select("id,platform,account_id,status,expires_at,scopes,metadata,access_token_encrypted,token_iv")
    .eq("id", body.id).eq("user_id", userId).maybeSingle();
  if (error) return fail("Connection unavailable", 503);
  if (!row || !isSocialPlatform(row.platform)) return fail("Account not found", 404);
  if (!configured(row.platform)) return fail("Provider is not enabled or configured", 409);
  if (storedStatus(row) === "reconnect" || !row.access_token_encrypted || !row.token_iv || !row.account_id) {
    return ok({ verification: { status: "reconnect", message: "Reconnect this account before verification.", missing: [] } });
  }
  let token: string;
  try { token = await decryptSecret(row.access_token_encrypted, row.token_iv); }
  catch { return fail("Stored credential could not be read; reconnect the account", 409); }
  const meta = row.metadata as { scope_source?: string } | null;
  const verification = await probeAccount(row.platform, row.account_id, token, row.scopes ?? [], meta?.scope_source, GRAPH);
  return ok({ verification });
}
