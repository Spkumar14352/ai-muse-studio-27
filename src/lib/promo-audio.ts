// Voice and music for Business Promo videos.
// Voice goes through /api/tts, which charges (and refunds) each clip itself.
// Music is made in the browser, so it costs nothing and needs no licence.
import { findLanguage } from "@/lib/languages";
import { charsPerWord, voiceoverClipCredits } from "@/lib/tts-pricing";

export type PromoVoice = "none" | "male" | "female" | "auto";

const VOICE_NAME = { male: "Roger", female: "Sarah", auto: "Aria" } as const;

/** Credits the voice will cost: exact for a finished plan, a guess before one exists. */
export function promoVoiceCredits(o: {
  voice: PromoVoice;
  language: string;
  lines?: string[];
  scenes: number;
  seconds: number;
}): number {
  if (o.voice === "none") return 0;
  const guess = (o.seconds / o.scenes) * 2.5 * charsPerWord(o.language);
  const sizes = o.lines
    ? o.lines.map((l) => Math.min(800, l.trim().length)).filter(Boolean)
    : new Array<number>(o.scenes).fill(guess);
  return sizes.reduce((sum, n) => sum + voiceoverClipCredits(n, o.language), 0);
}

/**
 * One clip per scene. Finished clips stay in `cache`, so trying again after a
 * failure never pays twice for the same line.
 */
export async function promoVoiceClips(
  lines: string[],
  o: {
    voice: PromoVoice;
    language: string;
    cache: Map<string, AudioBuffer>;
    speak: (text: string, voice: string, language: string) => Promise<Response>;
    signal?: AbortSignal;
  },
): Promise<(AudioBuffer | null)[]> {
  if (o.voice === "none") return lines.map(() => null);
  if (!findLanguage(o.language)?.voice)
    throw new Error(
      `There is no AI voice for ${o.language} yet. Choose "No voiceover" and try again.`,
    );
  const name = VOICE_NAME[o.voice];
  const decoder = new OfflineAudioContext(1, 1, 48000);
  const out: (AudioBuffer | null)[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (!text) {
      out.push(null);
      continue;
    }
    const key = [name, o.language, text].join("|");
    let clip = o.cache.get(key);
    if (!clip) {
      if (o.signal?.aborted) throw new Error("Cancelled");
      const res = await o.speak(text, name, o.language);
      if (!res.ok) {
        if (res.status === 402)
          throw Object.assign(new Error("Not enough credits for the voiceover."), {
            code: "insufficient_credits",
          });
        throw new Error("The voiceover couldn't be made. Please try again.");
      }
      clip = await decoder.decodeAudioData(await res.arrayBuffer());
      o.cache.set(key, clip);
    }
    out.push(clip);
  }
  return out;
}

/** A calm bed for softer moods, a beat for the rest. */
export function promoMusicStyle(mood: string, tone: string): "soft" | "beat" {
  return /calm|soft|gentle|ambient|emotional|inspir|luxur|elegant|minimal|peace|warm|cinematic|piano/i.test(
    `${mood} ${tone}`,
  )
    ? "soft"
    : "beat";
}
