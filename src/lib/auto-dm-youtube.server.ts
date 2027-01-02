// Auto DM on YouTube (server only). YouTube has no direct messages and no
// comment webhooks, so the worker checks new comments about every 5 minutes
// and answers matching ones with a public reply.
//
// YouTube rules kept here:
//  • the channel owner agreed to automatic replies and switched them on
//  • only comments on the user's own channel, made after it was switched on
//  • no comment text is stored; the rest is deleted within 30 days (see the
//    trigger_auto_dm_worker() migration)
//  • Google gives the whole app 10,000 quota units a day and a reply costs 50,
//    so replies are capped per day for the app and per channel
import { ingestEvents, planAllows, type Conn, type Intake, type Send } from "./auto-dm.server";

/* eslint-disable @typescript-eslint/no-explicit-any -- auto-DM tables are not in the generated types yet */
type Db = any;

const API = "https://www.googleapis.com/youtube/v3";
const DAY = 24 * 3600 * 1000;
const PAGE = 100;
const MAX_PAGES = 3;
const PER_CHANNEL_DAILY = 100;

/** Replies a day across all users. Raise it only after Google raises the quota. */
export function appDailyCap(): number {
  const n = Number(process.env.YOUTUBE_DAILY_REPLIES);
  return Number.isInteger(n) && n > 0 ? n : 150;
}

class YouTubeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string,
  ) {
    super(message);
  }
}

async function admin(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as Db;
}

async function token(conn: Conn): Promise<string> {
  const { youtubeAccessToken } = await import("./social-publish.server");
  return youtubeAccessToken(await admin(), conn.user_id, conn.id);
}

async function yt(accessToken: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new YouTubeError(
      String(j?.error?.message ?? `YouTube error ${res.status}`).replace(/<[^>]+>/g, ""),
      res.status,
      String(j?.error?.errors?.[0]?.reason ?? ""),
    );
  return j;
}

/** The saved channel must be one this login really controls. */
export async function assertOwnChannel(conn: Conn): Promise<void> {
  const j = await yt(await token(conn), "channels?part=id&mine=true&maxResults=50");
  if (!(j.items ?? []).some((c: any) => c.id === conn.account_id))
    throw new Error("This login doesn't own that YouTube channel. Reconnect it from Auto DM.");
}

/** Recent uploads so a rule can target one video. */
export async function listYouTubeVideos(
  conn: Conn,
): Promise<Array<{ id: string; caption: string; thumb?: string; permalink?: string }>> {
  const t = await token(conn);
  const ch = await yt(t, `channels?part=contentDetails&id=${encodeURIComponent(conn.account_id)}`);
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const j = await yt(
    t,
    `playlistItems?part=snippet&maxResults=25&playlistId=${encodeURIComponent(uploads)}`,
  );
  return (j.items ?? []).map((v: any) => {
    const id = String(v.snippet?.resourceId?.videoId ?? "");
    return {
      id,
      caption: String(v.snippet?.title ?? "").slice(0, 120),
      thumb: v.snippet?.thumbnails?.default?.url,
      permalink: `https://www.youtube.com/watch?v=${id}`,
    };
  });
}

/** Viewer comments made after `since`, without the channel's own. */
export function parseCommentThreads(body: any, channelId: string, since: number): Intake[] {
  const out: Intake[] = [];
  for (const item of body?.items ?? []) {
    const c = item?.snippet?.topLevelComment;
    const s = c?.snippet;
    const fromId = String(s?.authorChannelId?.value ?? "");
    const at = Date.parse(s?.publishedAt ?? "");
    if (!c?.id || !fromId || fromId === channelId || !Number.isFinite(at) || at < since) continue;
    out.push({
      kind: "comment",
      platform: "youtube",
      accountId: channelId,
      eventKey: `cmt:${c.id}`,
      fromId,
      fromName: s.authorDisplayName,
      text: String(s.textOriginal ?? s.textDisplay ?? ""),
      mediaId: item.snippet.videoId ?? null,
      at,
      payload: {}, // comment text is never stored
    });
  }
  return out;
}

async function pollChannel(db: Db, conn: Conn & { dm_subscribed_at: string }): Promise<number> {
  const since = Math.max(Date.parse(conn.dm_subscribed_at), Date.now() - DAY);
  const t = await token(conn);
  const fresh: Intake[] = [];
  let pageToken = "";
  for (let i = 0; i < MAX_PAGES; i++) {
    const q = new URLSearchParams({
      part: "snippet",
      allThreadsRelatedToChannelId: conn.account_id,
      order: "time",
      textFormat: "plainText",
      maxResults: String(PAGE),
      ...(pageToken ? { pageToken } : {}),
    });
    const j = await yt(t, `commentThreads?${q}`);
    const found = parseCommentThreads(j, conn.account_id, since);
    if (found.length === 0) break;
    const { data: seen, error } = await db
      .from("dm_events")
      .select("event_key")
      .in(
        "event_key",
        found.map((e) => `youtube:${e.eventKey}`),
      );
    if (error) throw new Error(error.message);
    const known = new Set((seen ?? []).map((r: any) => r.event_key));
    const unseen = found.filter((e) => !known.has(`youtube:${e.eventKey}`));
    fresh.push(...unseen);
    pageToken = String(j.nextPageToken ?? "");
    if (!pageToken || unseen.length < found.length) break; // reached comments already handled
  }
  // Oldest first, so the daily cap goes to whoever commented first.
  return (await ingestEvents(fresh.reverse())).length;
}

/**
 * Check every switched-on channel for new comments. The worker may run every
 * minute while messages are queued; only 5-minute marks poll, to save quota.
 */
export async function pollYouTubeComments(
  opts: { now?: Date; deadlineMs?: number } = {},
): Promise<{ channels: number; queued: number }> {
  const now = opts.now ?? new Date();
  const out = { channels: 0, queued: 0 };
  if (now.getUTCMinutes() % 5 !== 0) return out;
  const deadline = Date.now() + (opts.deadlineMs ?? 15_000);
  const db = await admin();
  const { data: conns, error } = await db
    .from("platform_connections")
    .select(
      "id, user_id, platform, account_id, status, dm_enabled, dm_subscribed_at, last_error, dm_rules!inner(id)",
    )
    .eq("platform", "youtube")
    .eq("status", "connected")
    .eq("dm_enabled", true)
    .not("dm_subscribed_at", "is", null)
    .eq("dm_rules.active", true)
    .order("dm_subscribed_at", { ascending: true });
  if (error) throw new Error(error.message);
  // Start at a different channel each time, so a full run never starves the last ones.
  const list = (conns ?? []) as Array<
    Conn & { dm_subscribed_at: string; last_error: string | null }
  >;
  const start = list.length ? Math.floor(now.getTime() / 300_000) % list.length : 0;
  const done = new Set<string>();
  const plans = new Map<string, boolean>();
  for (const conn of [...list.slice(start), ...list.slice(0, start)]) {
    if (Date.now() > deadline) break;
    if (done.has(conn.account_id) || !(await planAllows(conn.user_id, plans))) continue;
    done.add(conn.account_id);
    try {
      out.queued += await pollChannel(db, conn);
      out.channels += 1;
      if (conn.last_error)
        await db.from("platform_connections").update({ last_error: null }).eq("id", conn.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await db
        .from("platform_connections")
        .update({ last_error: `Couldn't check YouTube comments: ${message}`.slice(0, 300) })
        .eq("id", conn.id);
      if (e instanceof YouTubeError && isQuota(e)) break; // shared by every channel
    }
  }
  return out;
}

const isQuota = (e: YouTubeError) =>
  ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"].includes(
    e.reason,
  );

type SendResult = { result: string; fields: Record<string, unknown> };

/** Post one public reply. Returns what to save on the dm_sends row. */
export async function sendYouTubeReply(db: Db, conn: Conn, s: Send): Promise<SendResult> {
  const later = (minutes: number, error: string): SendResult => ({
    result: "deferred",
    fields: {
      status: "queued",
      error,
      attempts: s.attempts - 1, // waiting for quota is not a failed attempt
      next_attempt_at: new Date(Date.now() + minutes * 60_000).toISOString(),
    },
  });
  const failed = (error: string): SendResult => ({
    result: "failed",
    fields: { status: "failed", error: error.slice(0, 500), attempts: s.attempts },
  });

  const since = new Date(Date.now() - DAY).toISOString();
  const sent = () =>
    db
      .from("dm_sends")
      .select("id, platform_connections!inner(platform)", { count: "exact", head: true })
      .eq("platform_connections.platform", "youtube")
      .eq("status", "sent")
      .gte("sent_at", since);
  const [app, channel] = await Promise.all([sent(), sent().eq("connection_id", conn.id)]);
  if (app.error || channel.error) return later(5, "Couldn't check today's YouTube limit.");
  if ((channel.count ?? 0) >= PER_CHANNEL_DAILY || (app.count ?? 0) >= appDailyCap())
    return later(60, "Today's YouTube reply limit is reached. It will go out later.");

  try {
    await yt(await token(conn), "comments?part=snippet", {
      snippet: { parentId: s.comment_id, textOriginal: s.text },
    });
    return {
      result: "sent",
      fields: { status: "sent", sent_at: new Date().toISOString(), error: null },
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof YouTubeError) {
      if (isQuota(e)) return later(60, "YouTube's daily limit is reached. It will go out later.");
      // Only a clear "try again" is retried; anything else would fail again.
      if ((e.status >= 500 || e.status === 429) && s.attempts < 3) {
        const r = later(10, message);
        return { ...r, fields: { ...r.fields, attempts: s.attempts } };
      }
      return failed(message);
    }
    // Timed out: YouTube may already have posted it, so don't risk a duplicate.
    return failed(
      e instanceof Error && /Timeout|Abort/.test(e.name)
        ? "YouTube didn't answer in time; not retried to avoid a duplicate."
        : message,
    );
  }
}
