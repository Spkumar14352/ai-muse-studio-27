// Product Reel Maker: renders the scenes to an MP4 in the browser (WebCodecs).
// Nothing is uploaded and no AI provider is called.
import { promoFontCss } from "@/components/promo-studio/fonts";
import { cleanInput, type ReelInput } from "./plan";
import { REEL_H, REEL_W, reelScenes } from "./scenes";
import { reelSound } from "./sound";

const FPS = 30;
const MAX_SIDE = 1600;
export const UNSUPPORTED = "This browser can't make videos. Open CreatorFlow AI in Chrome or Edge.";

/** Opens a picked photo upright and small enough for a phone to animate smoothly. */
export async function loadPhoto(src: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(src, { imageOrientation: "from-image" });
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const v = document.createElement("canvas");
  v.width = Math.max(1, Math.round(bmp.width * k));
  v.height = Math.max(1, Math.round(bmp.height * k));
  const c = v.getContext("2d");
  if (!c) throw new Error("Couldn't open this photo.");
  c.imageSmoothingQuality = "high";
  c.drawImage(bmp, 0, 0, v.width, v.height);
  bmp.close();
  return v;
}

/** Loads only the letters this reel needs. */
export async function loadReelFonts(i: ReelInput): Promise<void> {
  const text = [i.title, i.hook, i.headline, i.brand, ...i.points].join("");
  await promoFontCss("en");
  if (/[\u0C00-\u0C7F]/.test(text)) await promoFontCss("te");
  if (/[\u0900-\u097F]/.test(text)) await promoFontCss("hi");
}

/** `soundMissing`: sound was wanted, but this browser can't encode it. */
export type ReelResult = { blob: Blob; seconds: number; soundMissing: boolean };

export async function renderProductReel(opts: {
  photos: HTMLCanvasElement[];
  logo?: HTMLCanvasElement | null;
  input: ReelInput;
  onProgress?: (part: number) => void;
  signal?: AbortSignal;
}): Promise<ReelResult> {
  const m = await import("mediabunny");
  const size = { width: REEL_W, height: REEL_H, bitrate: 8e6 };
  if (typeof VideoEncoder === "undefined" || !(await m.canEncodeVideo("avc", size)))
    throw new Error(UNSUPPORTED);

  const input = cleanInput(opts.input);
  await loadReelFonts(input);

  const view = document.createElement("canvas");
  view.width = REEL_W;
  view.height = REEL_H;
  const c = view.getContext("2d", { alpha: false });
  if (!c) throw new Error(UNSUPPORTED);
  const scenes = reelScenes(opts.photos, input, opts.logo ?? null);

  const target = new m.BufferTarget();
  const file = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const video = new m.CanvasSource(view, { codec: "avc", bitrate: 8e6, keyFrameInterval: 1 });
  file.addVideoTrack(video, { frameRate: FPS });
  const aac = { numberOfChannels: 2, sampleRate: 48000, bitrate: 128e3 };
  const wanted = input.design.sound !== "none";
  const canSound = wanted && (await m.canEncodeAudio("aac", aac).catch(() => false));
  const sound = canSound ? new m.AudioBufferSource({ codec: "aac", bitrate: 128e3 }) : null;
  if (sound) file.addAudioTrack(sound);

  try {
    await file.start();
    if (sound) {
      await sound.add(await reelSound(scenes));
      sound.close();
    }
    const frames = Math.round(FPS * scenes.len);
    for (let i = 0; i < frames; i++) {
      opts.signal?.throwIfAborted();
      scenes.draw(c, i / FPS);
      await video.add(i / FPS, 1 / FPS);
      if (i % 10 === 0) {
        opts.onProgress?.(i / frames);
        await new Promise((r) => setTimeout(r)); // keep the page responsive
      }
    }
    video.close();
    await file.finalize();
  } catch (e) {
    if (file.state !== "finalized") await file.cancel().catch(() => undefined);
    throw e;
  }
  if (!target.buffer) throw new Error("The video file came out empty. Please try again.");
  return {
    blob: new Blob([target.buffer], { type: "video/mp4" }),
    seconds: scenes.len,
    soundMissing: wanted && !canSound,
  };
}
