// Server-side plan enforcement. The browser hides locked features, but this
// is what actually stops a lower plan from using them.
import {
  ACTION_FEATURE,
  PLAN_ACCESS_SETTINGS_KEY,
  checkFeature,
  parseOverrides,
  planRequiredError,
  trialAllows,
  tierForPlan,
  type Tier,
} from "@/lib/plan-access";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function getUserTier(userId: string): Promise<{ tier: Tier; isAdmin: boolean }> {
  const db = await admin();
  const [{ data: isAdmin }, { data: sub }] = await Promise.all([
    db.rpc("is_admin", { _user_id: userId }),
    db
      .from("subscriptions")
      .select("plan_name, expires_at")
      .eq("user_id", userId)
      .eq("status", "active")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const row = sub as { plan_name?: string | null; expires_at?: string | null } | null;
  const expired = !!row?.expires_at && new Date(row.expires_at).getTime() < Date.now();
  return { tier: expired ? "free" : tierForPlan(row?.plan_name), isAdmin: !!isAdmin };
}

async function getOverrides() {
  const db = await admin();
  const { data } = await db
    .from("app_settings")
    .select("value")
    .eq("key", PLAN_ACCESS_SETTINGS_KEY)
    .maybeSingle();
  return parseOverrides((data as { value?: unknown } | null)?.value);
}

/** Throws `plan_required:{...}` when the user's plan doesn't include the feature. */
export async function assertFeature(userId: string, featureId: string): Promise<void> {
  const [{ tier, isAdmin }, overrides] = await Promise.all([getUserTier(userId), getOverrides()]);
  const check = checkFeature(featureId, tier, isAdmin, overrides);
  if (!check.allowed) throw planRequiredError(check.feature, check.required);
}

/** Enforce the feature behind a credit-charged action, if it has one. */
export async function assertActionAllowed(userId: string, action: string): Promise<void> {
  const featureId = ACTION_FEATURE[action];
  if (!featureId) return;
  if (featureId === "videos" && trialAllows(action, false) && (await onVideoTrial(userId))) {
    if (trialAllows(action, await hasUsedFreeVideo(userId))) return;
  }
  await assertFeature(userId, featureId);
}

/** True when the user's plan has no videos, so they're on the one free, watermarked video. */
export async function onVideoTrial(userId: string): Promise<boolean> {
  const [{ tier, isAdmin }, overrides] = await Promise.all([getUserTier(userId), getOverrides()]);
  return !checkFeature("videos", tier, isAdmin, overrides).allowed;
}

const FREE_VIDEO = "free_video";

export async function hasUsedFreeVideo(userId: string): Promise<boolean> {
  const db = await admin();
  const { data, error } = await db
    .from("credit_ledger")
    .select("id")
    .eq("user_id", userId)
    .eq("action", FREE_VIDEO)
    .limit(1);
  if (error) throw new Error("Couldn't check your plan. Please try again.");
  return (data ?? []).length > 0;
}

/** Records the free video with a 0-credit ledger row. The fixed key makes repeats harmless. */
export async function markFreeVideoUsed(userId: string): Promise<void> {
  const db = await admin();
  const { data, error } = await db.rpc("reserve_credits", {
    _user_id: userId,
    _amount: 0,
    _action: FREE_VIDEO,
    _project_id: null as unknown as string,
    _idempotency_key: `${userId}:${FREE_VIDEO}`,
    _description: "Free video (with watermark)",
  });
  const row = data as { ok?: boolean; ledger_id?: string } | null;
  if (error || !row?.ok || !row.ledger_id) throw new Error("Couldn't record the free video");
  await db.rpc("finalize_credits", { _ledger_id: row.ledger_id });
}

/** Max connected accounts per platform for this user (Infinity for admins). */
export async function maxAccountsPerPlatform(userId: string): Promise<number> {
  const { tier, isAdmin } = await getUserTier(userId);
  if (isAdmin) return Number.POSITIVE_INFINITY;
  const { MAX_ACCOUNTS_PER_PLATFORM } = await import("./plan-access");
  return MAX_ACCOUNTS_PER_PLATFORM[tier];
}
