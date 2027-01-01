import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmin } from "@/lib/require-admin";

/** Makes the MP4 the server just produced the account copy of a saved video. */
export const keepRenderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ path: z.string().max(200), videoId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const own = new RegExp(`^${context.userId}/mp4/[0-9a-f-]{36}\\.mp4$`);
    if (!own.test(data.path)) throw new Error("Invalid file");
    const { moveRenderToLibrary } = await import("@/lib/storage-cleanup.server");
    await moveRenderToLibrary(context.userId, data.path, data.videoId);
    return { ok: true };
  });

async function scan(adminId: string) {
  const { readStorage } = await import("@/lib/storage-cleanup.server");
  const { findUnusedFiles, matchLostVideos } = await import("@/lib/storage-cleanup");
  const s = await readStorage(adminId);
  return {
    groups: findUnusedFiles(s.files, s.references, adminId),
    lost: matchLostVideos(s.videos, s.files, s.references, adminId),
  };
}

/** Lists only; changes nothing. Covers the admin's own files and the home page's. */
export const scanStorageFn = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const { groups, lost } = await scan(context.adminId);
    return {
      groups: groups.map((g) => ({
        id: g.id,
        title: g.title,
        why: g.why,
        bytes: g.bytes,
        paths: g.files.map((f) => f.path),
      })),
      lost: lost.map((l) => ({
        videoId: l.video.id,
        title: l.video.title,
        bytes: l.file.size,
        savedAt: l.video.createdAt,
        fileAt: l.file.createdAt,
      })),
    };
  });

/** Deletes files the admin confirmed, and only those still unused in a fresh scan. */
export const deleteUnusedFilesFn = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: z.string().max(80),
        paths: z.array(z.string().max(300)).min(1).max(20000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { groups } = await scan(context.adminId);
    const shown = new Set(data.paths);
    const files = (groups.find((g) => g.id === data.groupId)?.files ?? []).filter((f) =>
      shown.has(f.path),
    );
    if (!files.length)
      throw new Error("These files are in use now or already gone. Nothing was deleted.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bucket = supabaseAdmin.storage.from(files[0].bucket);
    for (let i = 0; i < files.length; i += 500) {
      const { error } = await bucket.remove(files.slice(i, i + 500).map((f) => f.path));
      if (error) throw new Error(`Delete stopped after ${i} files: ${error.message}`);
    }
    console.info("[storage-cleanup] deleted", {
      admin: context.adminId,
      group: data.groupId,
      files: files.length,
    });
    return { files: files.length, bytes: files.reduce((a, f) => a + f.size, 0) };
  });

/** Links finished videos back to their files. Moves files; deletes nothing. */
export const relinkVideosFn = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .handler(async ({ context }) => {
    const { lost } = await scan(context.adminId);
    const { moveRenderToLibrary } = await import("@/lib/storage-cleanup.server");
    let fixed = 0;
    for (const l of lost) {
      await moveRenderToLibrary(context.adminId, l.file.path, l.video.id);
      fixed++;
    }
    return { fixed };
  });
