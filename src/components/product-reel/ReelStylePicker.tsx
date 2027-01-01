// Style choices for the photo reel, with a small live preview that plays the
// real scenes, so people see a choice before making the video.
import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CreatorFlowSelect } from "@/components/ui/creator-flow-select";
import {
  DESIGN_OPTIONS,
  REEL_TEMPLATES,
  cleanDesign,
  cleanInput,
  palette,
  planScenes,
  readable,
  type DesignKey,
  type ReelInput,
  type ReelTemplateChoice,
} from "@/lib/product-reel/plan";
import type { Style } from "@/lib/product-reel/saved-style";
import type { ReelPart, reelScenes } from "@/lib/product-reel/scenes";

type Shot = { canvas: HTMLCanvasElement };
type Scenes = ReturnType<typeof reelScenes>;
const SELECTS: { key: Exclude<DesignKey, "look">; label: string; part: ReelPart | "cut" | null }[] =
  [
    { key: "opening", label: "Opening", part: "opening" },
    { key: "showcase", label: "Showcase", part: "showcase" },
    { key: "priceScene", label: "Price scene", part: "price" },
    { key: "transition", label: "Transition", part: "cut" },
    { key: "pace", label: "Speed", part: "opening" },
    { key: "sound", label: "Sound", part: null },
  ];

/** Plain stand-ins, so styles can be tried before any photo is added. */
function standIns(): HTMLCanvasElement[] {
  return ["#d9dde8", "#e8ddd3", "#d6e6df"].map((color, i) => {
    const v = document.createElement("canvas");
    v.width = 800;
    v.height = 1000;
    const c = v.getContext("2d");
    if (!c) return v;
    c.fillStyle = color;
    c.fillRect(0, 0, 800, 1000);
    c.fillStyle = "#4b556e";
    c.textAlign = "center";
    c.font = "700 72px sans-serif";
    c.fillText(`Photo ${i + 1}`, 400, 520);
    return v;
  });
}

export function ReelStylePicker({
  input,
  photos,
  logo,
  paused,
  onChange,
}: {
  input: ReelInput;
  photos: Shot[];
  logo: Shot | null;
  /** True while a video is being made, so the preview doesn't slow it down. */
  paused: boolean;
  onChange: (patch: Partial<Style>) => void;
}) {
  const view = useRef<HTMLCanvasElement | null>(null);
  const scenes = useRef<Scenes | null>(null);
  const clock = useRef(0);
  const jump = useRef<ReelPart | "cut" | null>(null);
  const blank = useRef<HTMLCanvasElement[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  // Empty fields get example words in the preview only.
  const sample = useMemo<ReelInput>(
    () => ({
      ...input,
      title: input.title.trim() || "Your product",
      hook: input.hook.trim() || "Your hook line",
      headline: input.headline.trim() || "Big Words",
      points: input.points.some((p) => p.trim()) ? input.points : ["Point one", "Point two"],
      brand: input.brand.trim() || "Your Brand",
    }),
    [input],
  );
  const count = photos.length || 3;
  const plan = planScenes(cleanInput(sample), count);
  const signature = JSON.stringify(sample);

  // Rebuild shortly after the last change, then show it.
  useEffect(() => {
    if (paused) {
      setPlaying(false);
      return;
    }
    let stale = false;
    const wait = setTimeout(async () => {
      try {
        const [{ reelScenes }, { loadReelFonts }] = await Promise.all([
          import("@/lib/product-reel/scenes"),
          import("@/lib/product-reel/render"),
        ]);
        const ready = cleanInput(JSON.parse(signature) as ReelInput);
        await loadReelFonts(ready);
        if (stale) return;
        blank.current ??= standIns();
        const shots = photos.length ? photos.map((p) => p.canvas) : blank.current;
        const s = reelScenes(shots, ready, logo?.canvas ?? null);
        scenes.current = s;
        const part = jump.current;
        jump.current = null;
        if (part === "cut") clock.current = Math.max(0, (s.marks.points ?? 0) - 0.7);
        else if (part) clock.current = s.marks[part] ?? 0;
        clock.current = Math.min(clock.current, s.len - 0.05);
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const c = view.current?.getContext("2d");
        // At rest, show a finished frame; Play still starts from the beginning.
        const rest =
          !part && !clock.current
            ? 2
            : part && part !== "cut" && still
              ? clock.current + 1.6
              : clock.current;
        if (c) s.draw(c, rest);
        setFailed(false);
        if (part && !still) setPlaying(true);
      } catch {
        if (!stale) setFailed(true);
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
  }, [signature, photos, logo, paused]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let before = performance.now();
    const c = view.current?.getContext("2d");
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const s = scenes.current;
      // About 24 frames a second is enough here and is kinder to phones.
      if (!s || !c || now - before < 40) return;
      clock.current += Math.min(0.1, (now - before) / 1000);
      before = now;
      if (clock.current >= s.len) {
        clock.current = 0;
        s.draw(c, s.len - 0.05);
        setPlaying(false);
        return;
      }
      s.draw(c, clock.current);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const pick = (key: DesignKey, value: string, part: ReelPart | "cut" | null) => {
    jump.current = part;
    onChange({ design: cleanDesign({ ...input.design, [key]: value }) });
  };
  const brand = readable(input.color);
  const styleName = REEL_TEMPLATES.find((t) => t.value === plan.template)?.label.split(":")[0];
  const notes = [
    count < 2 && "Photo jump and the ring need 2 photos or more.",
    cleanInput(input).price === null &&
      ["phone", "paper"].includes(input.design.priceScene) &&
      "Add a price to use this price scene.",
  ].filter(Boolean);

  return (
    <section className="space-y-4" aria-label="Video style">
      <div>
        <h2 className="text-lg font-semibold">Video style</h2>
        <p className="text-xs text-muted-foreground">
          Pick a style, or choose each part. The preview plays your choice.
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_116px] items-start gap-4 sm:grid-cols-[minmax(0,1fr)_180px] sm:gap-5">
        <div className="sticky top-20 order-2 space-y-2">
          <canvas
            ref={view}
            width={1080}
            height={1920}
            role="img"
            aria-label="Preview of the reel"
            className="aspect-[9/16] w-full rounded-xl border border-border bg-black/20"
          />
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            disabled={paused || failed}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {playing ? "Pause" : "Play"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            {failed ? "The preview couldn't load. You can still make the reel." : "No sound here."}
          </p>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pr-style">Style</Label>
            <CreatorFlowSelect
              id="pr-style"
              value={input.template}
              options={REEL_TEMPLATES}
              disabled={paused}
              onValueChange={(v) => {
                jump.current = "opening";
                onChange({ template: v as ReelTemplateChoice });
              }}
            />
            {input.template === "auto" && (
              <p className="text-xs text-muted-foreground">Picked for this product: {styleName}</p>
            )}
          </div>

          <div role="group" aria-label="Background" className="space-y-1.5">
            <p className="text-sm font-medium">Background</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {DESIGN_OPTIONS.look.map((o) => {
                const p = palette(o.value, brand);
                const on = input.design.look === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    disabled={paused}
                    aria-pressed={on}
                    onClick={() => {
                      if (!on) pick("look", o.value, "opening");
                    }}
                    className={`flex min-h-11 items-center gap-2 rounded-xl border p-2 text-left text-sm ${on ? "border-primary bg-primary/10" : "border-border hover:border-primary/50"}`}
                  >
                    <span
                      aria-hidden
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-border text-xs font-black"
                      style={{ background: p.back[1], color: p.big }}
                    >
                      A
                    </span>
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {SELECTS.map(({ key, label, part }) => (
              <div key={key} className="min-w-0 space-y-1.5">
                <Label htmlFor={`pr-${key}`}>{label}</Label>
                <CreatorFlowSelect
                  id={`pr-${key}`}
                  value={input.design[key]}
                  options={DESIGN_OPTIONS[key]}
                  disabled={paused}
                  onValueChange={(v) => pick(key, v, part)}
                />
              </div>
            ))}
          </div>
          {notes.map((n) => (
            <p key={String(n)} className="text-xs text-amber-400">
              {n}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
