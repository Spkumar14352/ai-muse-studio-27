import { beforeEach, describe, expect, it, vi } from "vitest";
import { findUnusedFiles, matchLostVideos, type StoredFile } from "@/lib/storage-cleanup";

const U = "d5b4dd5b-cf2b-4b50-8863-a300c87154fc";
const GONE = "01c08c78-ce2f-4367-81b7-ac9a08c415a4";
const LIVE = "7d1881e9-3eff-4f1e-94f2-ae684ab035aa";
const PROJ = "3b946fd9-5a9b-4a5c-9b9a-b2e0cc155493";
const mp4 = (n: number) => `${U}/mp4/${n}8020b98-e057-4730-a6b1-c347c6eb286f.mp4`;
const f = (
  bucket: string,
  path: string,
  createdAt = "2026-11-19T10:00:00Z",
  etag = path,
): StoredFile => ({
  bucket,
  path,
  size: 10,
  etag,
  createdAt,
});
const now = Date.parse("2027-01-01T17:00:00Z");

describe("unused files", () => {
  const files = [
    f("library", `${U}/blobs/shot_${U}_${GONE}_s1`),
    f("library", `${U}/blobs/shot_${U}_${GONE}_s2`, "2027-01-01T16:00:00Z"),
    f("library", `${U}/blobs/shot_${U}_${LIVE}_s1`),
    f("library", `${U}/blobs/carousel_${GONE}_1`),
    f("landing", "showcase/1-a.webm", undefined, "same"),
    f("landing", "showcase/2-b.webm", undefined, "same"),
    f("landing", "showcase/3-c.webm", undefined, "only-copy"),
    f("renders", `${U}/${PROJ}-1795010329022.webm`),
    f("renders", mp4(1)),
    f("renders", mp4(2)),
  ];
  const refs = [
    JSON.stringify({ key: `cv:${U}:videojob:${LIVE}` }),
    JSON.stringify({
      key: `cv:${U}:output:${PROJ}`,
      value: `{"video_url":"https://x/${mp4(1)}?t=1"}`,
    }),
    JSON.stringify({ video_url: "https://x/showcase/2-b.webm" }),
  ].join("\n");
  const ids = (r: string) =>
    findUnusedFiles(files, r, U, now)
      .flatMap((g) => g.files.map((x) => x.path))
      .sort();

  it("lists only left-over clips, twins of a used file and replaced recordings", () => {
    expect(ids(refs)).toEqual([files[0].path, files[4].path, files[7].path].sort());
  });
  it("never lists server MP4s, lone landing files, or another person's clips", () => {
    const all = ids("");
    expect(all).not.toContain(mp4(2));
    expect(all.some((p) => p.startsWith("showcase/"))).toBe(false);
    const other = f("library", `aaaaaaaa-cf2b-4b50-8863-a300c87154fc/blobs/shot_${U}_${GONE}_s1`);
    expect(findUnusedFiles([other], "", U, now)).toEqual([]);
  });
  it("keeps an old recording when its MP4 is missing", () => {
    expect(
      findUnusedFiles(
        files.filter((x) => x.path !== mp4(1)),
        refs,
        U,
        now,
      ).some((g) => g.id === "old-renders"),
    ).toBe(false);
  });
});

describe("videos without a linked file", () => {
  const v = (id: string, createdAt: string) => ({ id, title: id, createdAt });
  it("pairs a video with the one MP4 made just before it, and skips unclear cases", () => {
    const files = [
      f("renders", mp4(1), "2026-11-19T10:54:08Z"),
      f("renders", mp4(2), "2026-11-23T14:16:03Z"),
      f("library", `${U}/blobs/video_${U}_has`, "2026-11-23T14:16:46Z"),
      f("renders", mp4(3), "2026-11-20T09:00:00Z"),
      f("renders", mp4(4), "2026-11-20T09:00:30Z"),
    ];
    const videos = [
      v("lost", "2026-11-19T10:54:37Z"),
      v("has", "2026-11-23T14:16:36Z"),
      v("unclear", "2026-11-20T09:01:00Z"),
      v("too-late", "2026-11-19T12:00:00Z"),
    ];
    const pairs = (refs: string) =>
      matchLostVideos(videos, files, refs, U).map((m) => [m.video.id, m.file.path]);
    expect(pairs("")).toEqual([["lost", mp4(1)]]);
    expect(pairs(mp4(1))).toEqual([]);
  });
});

const store = vi.hoisted(() => ({
  files: [] as string[],
  library: [] as string[],
  removed: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "d5b4dd5b-cf2b-4b50-8863-a300c87154fc" } } }),
    },
    storage: {
      from: () => ({
        list: async () => ({ data: store.files.map((name) => ({ name })), error: null }),
        remove: async (p: string[]) => void store.removed.push(...p),
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async () => ({
            data: store.library.map((storage_path) => ({ storage_path })),
            error: null,
          }),
        }),
      }),
    }),
  },
}));

describe("deleting a video project", () => {
  beforeEach(() => void (store.removed = []));
  it("removes its account clips, keeps library files and other projects, refuses vague prefixes", async () => {
    const { deleteCloudBlobs } = await import("@/lib/cloud-sync");
    store.files = [`shot_${U}_${GONE}_s1`, `shot_${U}_${GONE}_s2`, `shot_${U}_${LIVE}_s1`];
    store.library = [`${U}/blobs/shot_${U}_${GONE}_s2`];
    await deleteCloudBlobs(`shot:${U}:${GONE}:`);
    expect(store.removed).toEqual([`${U}/blobs/shot_${U}_${GONE}_s1`]);
    store.removed = [];
    await deleteCloudBlobs("shot:");
    expect(store.removed).toEqual([]);
  });
});
