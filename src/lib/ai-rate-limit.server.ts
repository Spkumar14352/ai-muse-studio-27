// Hourly cap for AI helpers that cost no credits. Uses the same request log as
// stock media search, so it holds across server instances.
export async function limitFreeAi(userId: string, action: string, perHour = 40): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  const { count, error } = await supabaseAdmin
    .from("stock_media_requests" as never)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("action", action)
    .gte("created_at", since);
  if (error) throw new Error("Please try again in a moment.");
  if ((count ?? 0) >= perHour)
    throw new Error("You've used this a lot in the last hour. Please try again later.");
  await supabaseAdmin
    .from("stock_media_requests" as never)
    .insert({ user_id: userId, action } as never);
}
