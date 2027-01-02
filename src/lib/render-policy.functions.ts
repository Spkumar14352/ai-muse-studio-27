// What the signed-in user's plan allows for videos: the free trial video and
// the watermark. The server decides; the browser only draws.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type RenderPolicy = {
  /** This plan doesn't include videos, so its videos carry the watermark. */
  watermark: boolean;
  /** The one free video has already been made. */
  freeVideoUsed: boolean;
};

export const getRenderPolicyFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RenderPolicy> => {
    const { onVideoTrial, hasUsedFreeVideo } = await import("@/lib/plan-access.server");
    const watermark = await onVideoTrial(context.userId);
    return { watermark, freeVideoUsed: watermark && (await hasUsedFreeVideo(context.userId)) };
  });

/** Called when a watermarked video is finished, whatever file type it is saved as. */
export const markFreeVideoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { onVideoTrial, markFreeVideoUsed } = await import("@/lib/plan-access.server");
    if (await onVideoTrial(context.userId)) await markFreeVideoUsed(context.userId);
    return { ok: true };
  });
