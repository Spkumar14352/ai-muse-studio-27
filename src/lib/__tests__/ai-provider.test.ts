import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiChatFetch } from "@/lib/ai-provider";

const calls: { model: string; reasoning?: unknown; max_tokens?: number }[] = [];
function answer(...statuses: number[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: statuses[calls.length - 1] ?? 200 });
    }),
  );
}
const ask = (body: object, opts?: { backup?: boolean }) =>
  aiChatFetch({ body: JSON.stringify(body) }, opts);

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("OPENROUTER_API_KEY", "test");
  vi.stubEnv("AI_MODEL_MAP", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("aiChatFetch", () => {
  it.each(["google/gemini-2.5-flash", "google/gemini-2.5-pro", "openai/gpt-5.5"])(
    "never sends the retired or costly %s",
    async (model) => {
      answer(200);
      await ask({ model });
      expect(calls).toHaveLength(1);
      expect(calls[0].model).toMatch(/^google\/gemini-3/);
    },
  );
  it("keeps thinking low so it can't eat the answer, unless the caller chose a level", async () => {
    answer(200, 200, 200);
    await ask({ model: "google/gemini-2.5-flash", max_tokens: 4000 });
    await ask({ model: "google/gemini-2.5-flash", reasoning: { max_tokens: 0 } });
    await ask({ model: "google/gemini-2.5-flash", reasoning: { effort: "high" } });
    expect(calls.map((c) => c.reasoning)).toEqual([
      { effort: "minimal" },
      { effort: "minimal" },
      { effort: "high" },
    ]);
    expect(calls[0].max_tokens).toBe(4000);
  });
  it("tries one other model when a model is gone", async () => {
    answer(404, 200);
    const res = await ask({ model: "google/gemini-2.5-flash" });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1].model).not.toBe(calls[0].model);
  });
  it("doesn't retry other errors, or where the price was fixed up front", async () => {
    answer(402);
    expect((await ask({ model: "google/gemini-2.5-flash" })).status).toBe(402);
    calls.length = 0;
    answer(404);
    expect((await ask({ model: "google/gemini-2.5-flash" }, { backup: false })).status).toBe(404);
    expect(calls).toHaveLength(1);
  });
});
