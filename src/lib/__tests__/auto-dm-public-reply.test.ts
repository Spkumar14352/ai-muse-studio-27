// Runs the real send queue against an in-memory table: the public "Sent you a
// DM" reply must follow what happened to the DM for the same comment.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  const run = () => {
    const hit = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    if (patch) for (const r of hit) Object.assign(r, patch);
    return hit.map((r) => ({ ...r }));
  };
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    limit: () => q,
    update: (p: Row) => ((patch = p), q),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), q),
    lte: (k: string, v: string) => (filters.push((r) => String(r[k]) <= v), q),
    gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), q),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => {
      const data = run();
      return Promise.resolve({ data, count: data.length, error: null }).then(ok);
    },
  };
  return q;
}

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: (t: string) => query(t) },
}));
vi.mock("../plan-access.server", () => ({ assertFeature: async () => undefined }));
vi.mock("../oauth-crypto.server", () => ({ decryptSecret: async () => "token" }));

import { runDueSends } from "../auto-dm.server";

const now = () => new Date().toISOString();
const send = (id: string, kind: string, status: string): Row => ({
  id,
  kind,
  status,
  user_id: "u",
  connection_id: "c",
  comment_id: "cm",
  recipient_id: "p",
  text: kind,
  attempts: 0,
  source_at: now(),
  next_attempt_at: now(),
  created_at: now(),
  updated_at: now(),
});
const row = (id: string) => tables.dm_sends.find((r) => r.id === id)!;

let dmFails = false;
const posted: string[] = [];
beforeEach(() => {
  dmFails = false;
  posted.length = 0;
  tables.platform_connections = [
    {
      id: "c",
      user_id: "u",
      platform: "instagram",
      account_id: "ig",
      status: "connected",
      dm_enabled: true,
      metadata: { page_id: "pg" },
      access_token_encrypted: "x",
      token_iv: "y",
    },
  ];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ access_token: "page" });
    const isDm = url.endsWith("/messages");
    if (isDm && dmFails)
      return Response.json({ error: { code: 10, message: "not allowed" } }, { status: 400 });
    posted.push(isDm ? "dm" : "public");
    return Response.json({ id: "1" });
  });
});

describe("public reply follows the DM", () => {
  it("sends the DM first, then the public reply", async () => {
    tables.dm_sends = [
      send("pub", "public_reply", "queued"),
      send("dm", "private_reply", "queued"),
    ];
    await runDueSends();
    expect(posted).toEqual(["dm", "public"]);
    expect(row("pub").status).toBe("sent");
  });
  it("is held back when Meta refuses the DM", async () => {
    dmFails = true;
    tables.dm_sends = [
      send("dm", "private_reply", "queued"),
      send("pub", "public_reply", "queued"),
    ];
    await runDueSends();
    expect(posted).toEqual([]);
    expect([row("dm").status, row("pub").status]).toEqual(["failed", "skipped"]);
  });
  it("waits, without using up an attempt, while the DM is still queued", async () => {
    tables.dm_sends = [
      { ...send("dm", "private_reply", "queued"), next_attempt_at: "2999-01-01" },
      send("pub", "public_reply", "queued"),
    ];
    await runDueSends();
    expect(posted).toEqual([]);
    expect(row("pub")).toMatchObject({ status: "queued", attempts: 0 });
  });
});
