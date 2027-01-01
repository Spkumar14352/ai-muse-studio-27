// Product Reel Maker: the reel is drawn and encoded in the browser, so there is
// no provider cost and no credit charge (same as "Final video render"). The
// plan check still happens here, on the server.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Throws `plan_required:{...}` when the caller's plan doesn't include Promo Video. */
export const authorizeProductReelFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertFeature } = await import("@/lib/plan-access.server");
    await assertFeature(context.userId, "promo_videos");
    return { ok: true as const };
  });
