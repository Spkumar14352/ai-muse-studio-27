import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkPath, trialAllows } from "@/lib/plan-access";
import { isHiddenPath, isMenuHidden } from "@/lib/hidden-features";
import { hashWebhookSecret } from "@/lib/agents/webhook-secret";

const state = { plan: "free", admin: false, used: false, rpc: [] as unknown[] };
vi.mock("@/integrations/supabase/client.server", () => {
  const rows = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order"]) q[k] = () => q;
    q.limit = () =>
      table === "credit_ledger"
        ? Promise.resolve({ data: state.used ? [{ id: "1" }] : [], error: null })
        : q;
    q.maybeSingle = async () => ({
      data: table === "subscriptions" ? { plan_name: state.plan, expires_at: null } : null,
    });
    return q;
  };
  return {
    supabaseAdmin: {
      from: rows,
      rpc: async (name: string, args: unknown) => {
        state.rpc.push([name, args]);
        return {
          data: name === "is_admin" ? state.admin : { ok: true, ledger_id: "L" },
          error: null,
        };
      },
    },
  };
});
const access = await import("@/lib/plan-access.server");

beforeEach(() => Object.assign(state, { plan: "free", admin: false, used: false, rpc: [] }));

describe("one free video", () => {
  it("lets a free user plan one video, then asks for an upgrade", async () => {
    await expect(access.assertActionAllowed("u", "video_script")).resolves.toBeUndefined();
    state.used = true;
    await expect(access.assertActionAllowed("u", "video_script")).rejects.toThrow("plan_required:");
    await expect(access.assertActionAllowed("u", "video_scenes_plan")).rejects.toThrow(
      "plan_required:",
    );
    await expect(access.assertActionAllowed("u", "video_seo")).resolves.toBeUndefined();
    await expect(access.assertActionAllowed("u", "video_audio")).resolves.toBeUndefined();
  });
  it("keeps everything else locked, and paid plans unlimited", async () => {
    for (const a of ["final_export", "promo_plan", "strategy", "seo_package"])
      await expect(access.assertActionAllowed("u", a)).rejects.toThrow("plan_required:");
    Object.assign(state, { plan: "creator", used: true });
    await expect(access.assertActionAllowed("u", "video_script")).resolves.toBeUndefined();
    expect(await access.onVideoTrial("u")).toBe(false);
  });
  it("records the free video for 0 credits under one fixed key", async () => {
    await access.markFreeVideoUsed("u");
    expect(state.rpc[0]).toEqual([
      "reserve_credits",
      expect.objectContaining({ _amount: 0, _idempotency_key: "u:free_video" }),
    ]);
    expect(trialAllows("narration", false)).toBe(false);
  });
  it("opens the pages a free video needs and no others", () => {
    expect(checkPath("/videos", "free", false).allowed).toBe(true);
    expect(checkPath("/projects/1", "free", false).allowed).toBe(true);
    for (const p of ["/studio/1", "/create", "/promo-videos"])
      expect(checkPath(p, "free", false).allowed).toBe(false);
  });
});

describe("server guards", () => {
  it("every server function that calls an AI model needs sign-in", () => {
    for (const f of readdirSync("src/lib").filter((n) => n.endsWith(".functions.ts"))) {
      const s = readFileSync(`src/lib/${f}`, "utf8");
      for (const part of s.split(/export const (?=\w+ = createServerFn)/).slice(1)) {
        if (/gatewayChat|aiChatFetch|shortenLinesWithAi|fal\.run/.test(part))
          expect(/requireSupabaseAuth|requireAdmin/.test(part), `${f}: ${part.slice(0, 40)}`).toBe(
            true,
          );
      }
    }
  });
  it("charges the same credits as before, now on the server", () => {
    const costs = readFileSync("src/lib/credits-guard.server.ts", "utf8");
    for (const c of [
      "promo_plan: 2,",
      "promo_scene_regen: 1,",
      "ad_copy: 1,",
      "seo_package: 5,",
      "seo_regen: 1,",
    ])
      expect(costs).toContain(c);
  });
  it("hides unfinished pages and stores only a hash of the webhook secret", async () => {
    for (const p of ["/series", "/tools"]) expect(isHiddenPath(p)).toBe(true);
    expect(isHiddenPath("/seo")).toBe(false);
    // Auto DM: open by link (waitlist), in the menus for admins only.
    expect(isHiddenPath("/auto-dm")).toBe(false);
    expect(isMenuHidden("/auto-dm", false)).toBe(true);
    expect(isMenuHidden("/auto-dm", true)).toBe(false);
    expect(isMenuHidden("/series", true)).toBe(true);
    expect(await hashWebhookSecret("abc")).toMatch(/^sha256:ba7816bf/);
  });
});
