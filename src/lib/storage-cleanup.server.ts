import type { SavedVideo, StoredFile } from "@/lib/storage-cleanup";

async function db() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function listFolder(bucket: string, folder: string): Promise<StoredFile[]> {
  const store = (await db()).storage.from(bucket);
  const out: StoredFile[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await store.list(folder, {
      limit: 1000,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error(`Couldn't read storage: ${error.message}`);
    for (const f of data ?? []) {
      if (!f.id) continue; // a sub-folder
      const meta = (f.metadata ?? {}) as { size?: number; eTag?: string };
      out.push({
        bucket,
        path: `${folder}/${f.name}`,
        size: meta.size ?? 0,
        etag: meta.eTag ?? null,
        createdAt: f.created_at ?? new Date().toISOString(),
      });
    }
    if ((data ?? []).length < 1000) return out;
  }
}

/**
 * The admin's own files plus the home page's. Every read must succeed: a
 * missing reference would make a file in use look unused.
 */
export async function readStorage(userId: string) {
  const admin = await db();
  const files = (
    await Promise.all([
      listFolder("library", `${userId}/blobs`),
      listFolder("renders", userId),
      listFolder("renders", `${userId}/mp4`),
      listFolder("landing", "showcase"),
    ])
  ).flat();

  const lines: string[] = [];
  // Pages by "after the last row seen", so a row deleted mid-scan can't hide another one.
  const collect = async (table: string, columns = "*", mine = true) => {
    const by = table === "user_kv" ? "key" : "id";
    for (let last: string | null = null; ;) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q = (admin as any).from(table).select(columns).order(by).limit(200);
      if (mine) q = q.eq("user_id", userId);
      if (last !== null) q = q.gt(by, last);
      const { data, error } = await q;
      if (error) throw new Error(`Couldn't read ${table}: ${error.message}`);
      const rows = (data ?? []) as Record<string, unknown>[];
      for (const row of rows) lines.push(JSON.stringify(row));
      if (rows.length < 200) return;
      last = String(rows[rows.length - 1][by]);
    }
  };
  // One after another keeps the reads light. Pictures stored inside project rows aren't files.
  await collect("projects", "id, metadata, distribution, cover_image_url, poster_url");
  await collect("user_kv", "key, value");
  await collect("asset_library");
  await collect("scheduled_posts");
  await collect("content_plan_items", "*", false);
  await collect("agent_tasks", "*", false);
  await collect("landing_media", "*", false);
  await collect("promo_creatives", "*", false);

  const { data: saved, error } = await admin
    .from("user_kv" as never)
    .select("key, value")
    .eq("user_id", userId)
    .like("key", `cv:${userId}:video:%`);
  if (error) throw new Error(`Couldn't read saved videos: ${error.message}`);
  const videos = ((saved ?? []) as { value: unknown }[]).flatMap((r): SavedVideo[] => {
    try {
      const v = (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as {
        id?: string;
        title?: string;
        created_at?: string;
      };
      return v?.id && v.created_at
        ? [{ id: v.id, title: v.title ?? "Video", createdAt: v.created_at }]
        : [];
    } catch {
      return [];
    }
  });
  return { files, references: lines.join("\n"), videos };
}

/** Moves a finished MP4 from "renders" to the place the app looks for a saved video. */
export async function moveRenderToLibrary(
  userId: string,
  path: string,
  videoId: string,
): Promise<void> {
  const { error } = await (
    await db()
  ).storage
    .from("renders")
    .move(path, `${userId}/blobs/video_${userId}_${videoId}`, { destinationBucket: "library" });
  if (error) throw new Error(`Couldn't keep the video: ${error.message}`);
}
