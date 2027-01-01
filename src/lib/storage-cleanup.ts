// Which stored files nothing uses any more. Pure, so it can be tested: the
// server lists the files and collects every place that can mention one.

export type StoredFile = {
  bucket: string;
  path: string;
  size: number;
  etag: string | null;
  createdAt: string;
};
export type CleanupGroup = {
  id: string;
  title: string;
  why: string;
  bytes: number;
  files: StoredFile[];
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const DAY = 86_400_000;

export function findUnusedFiles(
  files: StoredFile[],
  /** Text of every database row that can point at a file. */
  references: string,
  userId: string,
  now = Date.now(),
): CleanupGroup[] {
  const groups = new Map<string, CleanupGroup>();
  const add = (id: string, title: string, why: string, f: StoredFile) => {
    const g = groups.get(id) ?? { id, title, why, bytes: 0, files: [] };
    g.files.push(f);
    g.bytes += f.size;
    groups.set(id, g);
  };
  const fileName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  const used = (f: StoredFile) => references.includes(fileName(f.path));
  const shot = new RegExp(`^${userId}/blobs/shot_${userId}_(${UUID})_`);
  const oldRender = new RegExp(`^${userId}/(${UUID})-\\d+\\.webm$`);

  for (const f of files) {
    // Something made today may not be saved yet.
    if (!(now - new Date(f.createdAt).getTime() > DAY) || used(f)) continue;
    const day = f.createdAt.slice(0, 10);

    const job = f.bucket === "library" ? shot.exec(f.path)?.[1] : undefined;
    if (job) {
      if (!references.includes(job))
        add(
          `clips:${job}`,
          `Clips from a deleted video (${day})`,
          "The video project is gone; these clips were left behind.",
          f,
        );
      continue;
    }
    if (f.bucket === "landing") {
      const twin = files.find(
        (o) =>
          o.bucket === "landing" &&
          o.path !== f.path &&
          !!f.etag &&
          o.etag === f.etag &&
          o.size === f.size &&
          used(o),
      );
      if (twin) add("landing", "Home page duplicates", "The home page uses an identical copy.", f);
      continue;
    }
    const project = f.bucket === "renders" ? oldRender.exec(f.path)?.[1] : undefined;
    if (project) {
      // Only when that project's saved output points at an MP4 that still exists.
      const mp4 = files.some((o) => {
        if (o.bucket !== "renders" || !o.path.startsWith(`${userId}/mp4/`)) return false;
        const at = references.indexOf(o.path);
        return (
          at >= 0 && references.slice(references.lastIndexOf("\n", at) + 1, at).includes(project)
        );
      });
      if (mp4)
        add("old-renders", "Old WebM recordings", "The project now uses its MP4 version.", f);
    }
  }
  return [...groups.values()].sort((a, b) => b.bytes - a.bytes);
}

export type SavedVideo = { id: string; title: string; createdAt: string };

/**
 * Finished videos with no file in the account, paired with the MP4 the server
 * made moments before each was saved. Only clear one-to-one matches count.
 */
export function matchLostVideos(
  videos: SavedVideo[],
  files: StoredFile[],
  references: string,
  userId: string,
): { video: SavedVideo; file: StoredFile }[] {
  const has = (id: string) =>
    files.some((f) => f.bucket === "library" && f.path === `${userId}/blobs/video_${userId}_${id}`);
  const spare = files.filter(
    (f) =>
      f.bucket === "renders" && f.path.startsWith(`${userId}/mp4/`) && !references.includes(f.path),
  );
  const near = (v: SavedVideo, f: StoredFile) => {
    const gap = new Date(v.createdAt).getTime() - new Date(f.createdAt).getTime();
    return gap >= 0 && gap <= 120_000;
  };
  const out: { video: SavedVideo; file: StoredFile }[] = [];
  for (const video of videos) {
    if (has(video.id)) continue;
    const found = spare.filter((f) => near(video, f));
    if (found.length === 1 && videos.filter((v) => near(v, found[0])).length === 1)
      out.push({ video, file: found[0] });
  }
  return out;
}
