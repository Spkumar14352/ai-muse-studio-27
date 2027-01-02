// YouTube: new comments are found by polling and answered with one public reply.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
let n = 0;

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  let added: Row | null = null;
  let dup = false;
  const run = () => {
    if (added) return [added];
    const hit = (tables[table] ??= []).filter((r) => filters.every((f) => f(r)));
    if (patch) for (const r of hit) Object.assign(r, patch);
    return hit.map((r) => ({ ...r }));
  };
  const result = () => (dup ? { data: null, error: { code: "23505", message: "dup" } } : null);
  // Joined columns ("dm_rules.active") aren't modelled here.
  const f = (k: string, t: (v: unknown) => boolean) => {
    if (!k.includes(".")) filters.push((r) => t(r[k]));
    return q;
  };
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    limit: () => q,
    not: (k: string) => f(k, (v) => v != null),
    update: (p: Row) => ((patch = p), q),
    insert: (r: Row) => {
      dup =
        table === "dm_events" && (tables[table] ??= []).some((x) => x.event_key === r.event_key);
      added = {
        id: `n${++n}`,
        attempts: 0,
        status: "queued",
        next_attempt_at: now(),
        created_at: now(),
        ...r,
      };
      if (!dup) (tables[table] ??= []).push(added);
      return q;
    },
    eq: (k: string, v: unknown) => f(k, (x) => x === v),
    in: (k: string, v: unknown[]) => f(k, (x) => v.includes(x)),
    lt: (k: string, v: string) => f(k, (x) => String(x) < v),
    lte: (k: string, v: string) => f(k, (x) => String(x) <= v),
    gte: (k: string, v: string) => f(k, (x) => String(x) >= v),
    maybeSingle: async () => result() ?? { data: run()[0] ?? null, error: null },
    then: (ok: (v: unknown) => unknown) => {
      const data = run();
      return Promise.resolve(result() ?? { data, count: data.length, error: null }).then(ok);
    },
  };
  return q;
}
const now = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: (t: string) => query(t) },
}));
let allowed = true;
vi.mock("../plan-access.server", () => ({
  assertFeature: async () => {
    if (!allowed) throw new Error("plan");
  },
}));
vi.mock("../social-publish.server", () => ({ youtubeAccessToken: async () => "tok" }));

import { runDueSends } from "../auto-dm.server";
import { assertOwnChannel, pollYouTubeComments } from "../auto-dm-youtube.server";

const at5 = new Date("2027-01-02T10:05:10Z");
const comment = (id: string, text: string, from = "viewer", when = ago(2)) => ({
  snippet: {
    videoId: "v1",
    topLevelComment: {
      id,
      snippet: {
        textOriginal: text,
        authorChannelId: { value: from },
        authorDisplayName: "@v",
        publishedAt: when,
      },
    },
  },
});
let items: unknown[] = [];
let fail: { status: number; reason: string } | null = null;
const posted: Array<{ parentId: string; textOriginal: string }> = [];

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  items = [];
  fail = null;
  allowed = true;
  posted.length = 0;
  delete process.env.YOUTUBE_DAILY_REPLIES;
  tables.platform_connections = [
    {
      id: "c",
      user_id: "u",
      platform: "youtube",
      account_id: "me",
      status: "connected",
      dm_enabled: true,
      dm_subscribed_at: ago(60),
    },
  ];
  tables.dm_rules = [
    {
      id: "r",
      user_id: "u",
      connection_id: "c",
      trigger: "comment_keyword",
      media_id: null,
      keywords: ["guide"],
      match_mode: "contains",
      dm_text: "Here it is",
      link_url: "https://x.test/g",
      public_replies: [],
      active: true,
    },
  ];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("/channels")) return Response.json({ items: [{ id: "me" }] });
    if (url.includes("/commentThreads")) return Response.json({ items });
    if (fail)
      return Response.json(
        { error: { message: "no", errors: [{ reason: fail.reason }] } },
        { status: fail.status },
      );
    posted.push(JSON.parse(String(init?.body)).snippet);
    return Response.json({ id: "1" });
  });
});

describe("YouTube auto replies", () => {
  it("answers a matching comment once, with the link, and stores no comment text", async () => {
    items = [comment("a", "GUIDE please"), comment("b", "nice video", "other")];
    expect(await pollYouTubeComments({ now: at5 })).toEqual({ channels: 1, queued: 1 });
    await runDueSends();
    await pollYouTubeComments({ now: at5 });
    await runDueSends();
    expect(posted).toEqual([{ parentId: "a", textOriginal: "Here it is\n\nhttps://x.test/g" }]);
    expect(JSON.stringify(tables.dm_events)).not.toContain("GUIDE");
    expect(tables.dm_contacts ?? []).toEqual([]);
  });
  it("skips own comments, comments from before it was switched on, and repeat commenters", async () => {
    items = [
      comment("own", "guide", "me"),
      comment("old", "guide", "x", ago(90)),
      comment("1", "guide", "fan"),
      comment("2", "guide guide", "fan"),
    ];
    expect((await pollYouTubeComments({ now: at5 })).queued).toBe(1);
  });
  it("polls only on 5-minute marks and only for plans that include it", async () => {
    items = [comment("a", "guide")];
    expect((await pollYouTubeComments({ now: new Date("2027-01-02T10:06:00Z") })).channels).toBe(0);
    allowed = false;
    expect((await pollYouTubeComments({ now: at5 })).channels).toBe(0);
  });
  it("waits at the daily cap and when Google's quota runs out", async () => {
    items = [comment("a", "guide")];
    await pollYouTubeComments({ now: at5 });
    fail = { status: 403, reason: "quotaExceeded" };
    await runDueSends();
    expect(tables.dm_sends[0]).toMatchObject({ status: "queued", attempts: 0 });
    fail = null;
    process.env.YOUTUBE_DAILY_REPLIES = "1";
    tables.dm_sends[0].next_attempt_at = now();
    tables.dm_sends.push({ id: "z", connection_id: "c", status: "sent", sent_at: now() });
    await runDueSends();
    expect(tables.dm_sends[0].status).toBe("queued");
    expect(posted).toEqual([]);
  });
  it("doesn't retry a refused reply", async () => {
    items = [comment("a", "guide")];
    await pollYouTubeComments({ now: at5 });
    fail = { status: 403, reason: "commentsDisabled" };
    await runDueSends();
    expect(tables.dm_sends[0].status).toBe("failed");
  });
  it("refuses a channel this login doesn't own", async () => {
    const conn = { ...tables.platform_connections[0], account_id: "someone-else" };
    await expect(assertOwnChannel(conn as never)).rejects.toThrow(/doesn't own/);
  });
});
