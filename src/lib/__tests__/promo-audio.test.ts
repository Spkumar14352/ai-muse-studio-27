import { beforeAll, describe, expect, it, vi } from "vitest";
import { promoMusicStyle, promoVoiceClips, promoVoiceCredits } from "@/lib/promo-audio";

beforeAll(() => {
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = async () => ({ duration: 2 });
    },
  );
});
const ok = () => new Response(new ArrayBuffer(4));
const base = { voice: "auto" as const, language: "English" };

describe("promo voice", () => {
  it("prices each line the way /api/tts charges it", () => {
    const o = { ...base, scenes: 2, seconds: 10 };
    expect(promoVoiceCredits({ ...o, lines: ["a".repeat(100), "b".repeat(101), " "] })).toBe(3);
    expect(promoVoiceCredits({ ...o, language: "Telugu", lines: ["a"] })).toBe(2);
    expect(promoVoiceCredits({ ...o, voice: "none", lines: ["a"] })).toBe(0);
    expect(promoVoiceCredits({ ...base, scenes: 6, seconds: 30 })).toBe(6);
  });
  it("does not pay again for finished lines after a failure", async () => {
    const cache = new Map();
    const speak = vi
      .fn()
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(new Response("", { status: 500 }));
    await expect(promoVoiceClips(["one", "two"], { ...base, cache, speak })).rejects.toThrow(
      "couldn't be made",
    );
    speak.mockResolvedValue(ok());
    expect(await promoVoiceClips(["one", "", "two"], { ...base, cache, speak })).toHaveLength(3);
    expect(speak.mock.calls.map((c) => c[0])).toEqual(["one", "two", "two"]);
  });
  it("asks for nothing when voice is off or the balance runs out", async () => {
    const speak = vi.fn().mockResolvedValue(new Response("", { status: 402 }));
    expect(
      await promoVoiceClips(["x"], { ...base, voice: "none", cache: new Map(), speak }),
    ).toEqual([null]);
    expect(speak).not.toHaveBeenCalled();
    await expect(promoVoiceClips(["x"], { ...base, cache: new Map(), speak })).rejects.toThrow(
      "Not enough credits",
    );
  });
  it("picks a music style from the mood", () => {
    expect(promoMusicStyle("uplifting", "Energetic")).toBe("beat");
    expect(promoMusicStyle("calm piano", "Luxury")).toBe("soft");
  });
});
