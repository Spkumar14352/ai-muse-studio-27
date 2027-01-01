// Photo reel: product photos in, finished 9:16 MP4 out. Made in the browser.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Clapperboard, Download, FolderPlus, ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { CreatorFlowSelect } from "@/components/ui/creator-flow-select";
import { listBrandKitsFn } from "@/lib/brand-kit.functions";
import { safeName, saveBlob } from "@/lib/downloads";
import { saveUrlToLibrary } from "@/lib/save-to-library";
import { ReelStylePicker } from "./ReelStylePicker";
import { readSavedStyle, saveStyle } from "@/lib/product-reel/saved-style";
import { authorizeProductReelFn } from "@/lib/product-reel.functions";
import {
  CURRENCIES,
  REEL_LIMITS as MAX,
  DEFAULT_DESIGN,
  missing,
  type ReelInput,
} from "@/lib/product-reel/plan";

type Photo = { id: string; url: string; canvas: HTMLCanvasElement };
type Made = { url: string; blob: Blob; soundMissing: boolean; title: string; saved: boolean };

const START: ReelInput = {
  title: "",
  price: null,
  currency: "INR",
  hook: "",
  headline: "",
  points: ["", "", ""],
  brand: "",
  site: "",
  color: "#ea580c",
  template: "auto",
  design: DEFAULT_DESIGN,
};
const POINT_HINTS = ["100% cotton", "Slim fit", "Sizes S to 3XL"];

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ProductReelMaker() {
  const authorize = useServerFn(authorizeProductReelFn);
  const listKits = useServerFn(listBrandKitsFn);
  const [form, setForm] = useState<ReelInput>(START);
  const [price, setPrice] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [logo, setLogo] = useState<Photo | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [saving, setSaving] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const result = useRef<HTMLElement | null>(null);
  const live = useRef<{ photos: Photo[]; logo: Photo | null; made: Made | null }>({
    photos,
    logo,
    made,
  });
  live.current = { photos, logo, made };
  const set = (patch: Partial<ReelInput>) => setForm((f) => ({ ...f, ...patch }));
  const busy = progress !== null;

  // Free the previews and stop a running render when leaving the page.
  useEffect(
    () => () => {
      abort.current?.abort();
      const l = live.current;
      [...l.photos, l.logo, l.made].forEach((x) => x && URL.revokeObjectURL(x.url));
    },
    [],
  );

  // Start from the style this person used last time in this browser.
  useEffect(() => {
    const last = readSavedStyle();
    if (last) setForm((f) => ({ ...f, ...last }));
  }, []);

  // Start from the default brand kit, without touching anything already typed.
  const kits = useQuery({ queryKey: ["brand-kits"], queryFn: () => listKits(), staleTime: 60_000 });
  const kit = kits.data?.[0];
  useEffect(() => {
    if (!kit) return;
    setForm((f) => ({
      ...f,
      brand: f.brand || kit.metadata?.businessName || kit.name || "",
      site: f.site || kit.metadata?.website || "",
      color:
        f.color === START.color && /^#[0-9a-f]{6}$/i.test(kit.primary_color ?? "")
          ? kit.primary_color!
          : f.color,
    }));
  }, [kit]);

  const open = async (file: File): Promise<Photo | null> => {
    try {
      const { loadPhoto } = await import("@/lib/product-reel/render");
      const canvas = await loadPhoto(file);
      return { id: crypto.randomUUID(), url: URL.createObjectURL(file), canvas };
    } catch {
      toast.error(`Couldn't open ${file.name}. Use a JPG, PNG or WebP photo.`);
      return null;
    }
  };
  const addPhotos = async (files: FileList | null) => {
    const room = MAX.photos - photos.length;
    const list = Array.from(files ?? []);
    if (list.length > room) toast.info(`Up to ${MAX.photos} photos. The extra ones were left out.`);
    const opened = await Promise.all(list.slice(0, room).map(open));
    setPhotos((p) => [...p, ...opened.filter((x): x is Photo => !!x)].slice(0, MAX.photos));
  };
  const removePhoto = (p: Photo) => {
    URL.revokeObjectURL(p.url);
    setPhotos((l) => l.filter((x) => x.id !== p.id));
  };
  const changeLogo = async (file: File | undefined) => {
    if (!file) return;
    const next = await open(file);
    if (!next) return;
    if (logo) URL.revokeObjectURL(logo.url);
    setLogo(next);
  };

  const logoInput = useRef<HTMLInputElement | null>(null);
  const removeLogo = () => {
    if (logo) URL.revokeObjectURL(logo.url);
    setLogo(null);
    if (logoInput.current) logoInput.current.value = "";
  };

  const input: ReelInput = { ...form, price: price.trim() ? Number(price) : null };
  const todo = missing(input, photos.length);

  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (todo || busy) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress(0);
    try {
      await authorize();
      const { renderProductReel } = await import("@/lib/product-reel/render");
      const r = await renderProductReel({
        photos: photos.map((p) => p.canvas),
        logo: logo?.canvas,
        input,
        signal: ctl.signal,
        onProgress: (p) => setProgress(Math.round(p * 100)),
      });
      if (made) URL.revokeObjectURL(made.url);
      setMade({
        url: URL.createObjectURL(r.blob),
        blob: r.blob,
        soundMissing: r.soundMissing,
        title: input.title.trim(),
        saved: false,
      });
      toast.success("Your reel is ready");
      // On a phone the result sits below the form.
      requestAnimationFrame(() =>
        result.current?.scrollIntoView({ block: "start", behavior: "smooth" }),
      );
    } catch (err) {
      const text = err instanceof Error ? err.message : "";
      if (!ctl.signal.aborted) toast.error(text || "Couldn't make the reel. Please try again.");
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const save = async () => {
    if (!made || saving) return;
    setSaving(true);
    try {
      await saveUrlToLibrary({
        url: made.url,
        kind: "video",
        title: made.title,
        tags: ["product-reel"],
      });
      setMade((m) => (m?.url === made.url ? { ...m, saved: true } : m));
      toast.success("Saved to your Library");
    } catch {
      toast.error("Couldn't save to your Library. Download the video and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="p-5 sm:p-6">
        <form onSubmit={make} className="space-y-6">
          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-semibold">Product photos</h2>
              <p className="text-xs text-muted-foreground">
                1 to {MAX.photos} photos. The first one opens the reel. 3 or more look best.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {photos.map((p, i) => (
                <div
                  key={p.id}
                  className="relative aspect-[4/5] overflow-hidden rounded-xl border border-border bg-white"
                >
                  <img
                    src={p.url}
                    alt={`Photo ${i + 1}`}
                    className="h-full w-full object-contain"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removePhoto(p)}
                    aria-label={`Remove photo ${i + 1}`}
                    className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {photos.length < MAX.photos && (
                <label className="grid aspect-[4/5] cursor-pointer place-items-center rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground hover:border-primary focus-within:ring-2 focus-within:ring-primary">
                  <span className="space-y-1">
                    <ImagePlus className="mx-auto h-5 w-5" />
                    <span className="block">Add photos</span>
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={busy}
                    className="sr-only"
                    onChange={(e) => {
                      void addPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="pr-title" label="Product name">
                <Input
                  id="pr-title"
                  value={form.title}
                  maxLength={MAX.title}
                  placeholder="Black slim fit cotton shirt"
                  onChange={(e) => set({ title: e.target.value })}
                />
              </Field>
            </div>
            <Field id="pr-price" label="Price (optional)">
              <Input
                id="pr-price"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={price}
                placeholder="591"
                onChange={(e) => setPrice(e.target.value)}
              />
            </Field>
            <Field id="pr-currency" label="Currency">
              <CreatorFlowSelect
                id="pr-currency"
                value={form.currency}
                options={CURRENCIES}
                onValueChange={(currency) => set({ currency })}
              />
            </Field>
            <Field id="pr-hook" label="Hook line" hint="The first line people read.">
              <Input
                id="pr-hook"
                value={form.hook}
                maxLength={MAX.hook}
                placeholder="One shirt for every plan"
                onChange={(e) => set({ hook: e.target.value })}
              />
            </Field>
            <Field id="pr-big" label="Big words" hint="2 or 3 short words, shown huge.">
              <Input
                id="pr-big"
                value={form.headline}
                maxLength={MAX.headline}
                placeholder="All Black"
                onChange={(e) => set({ headline: e.target.value })}
              />
            </Field>
          </section>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Selling points</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {POINT_HINTS.map((hint, i) => (
                <Input
                  key={hint}
                  aria-label={`Selling point ${i + 1}`}
                  value={form.points[i]}
                  maxLength={MAX.point}
                  placeholder={hint}
                  onChange={(e) =>
                    set({ points: form.points.map((p, k) => (k === i ? e.target.value : p)) })
                  }
                />
              ))}
            </div>
          </fieldset>

          <section className="grid gap-4 sm:grid-cols-2">
            <Field id="pr-brand" label="Brand name">
              <Input
                id="pr-brand"
                value={form.brand}
                maxLength={MAX.brand}
                placeholder="Your store"
                onChange={(e) => set({ brand: e.target.value })}
              />
            </Field>
            <Field id="pr-site" label="Website or @handle (optional)">
              <Input
                id="pr-site"
                value={form.site}
                placeholder="yourstore.com"
                onChange={(e) => set({ site: e.target.value })}
              />
            </Field>
            <Field
              id="pr-color"
              label="Brand colour"
              hint="Very light colours are deepened so the words stay readable."
            >
              <input
                id="pr-color"
                type="color"
                value={form.color}
                onChange={(e) => set({ color: e.target.value })}
                className="h-10 w-full cursor-pointer rounded-xl border border-border bg-transparent p-1"
              />
            </Field>
            <Field id="pr-logo" label="Logo (optional)" hint="Shown on the last scene.">
              <div className="flex items-center gap-2">
                <Input
                  id="pr-logo"
                  ref={logoInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void changeLogo(e.target.files?.[0])}
                />
                {logo && (
                  <>
                    <img
                      src={logo.url}
                      alt="Your logo"
                      className="h-10 w-10 rounded bg-white object-contain"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove logo"
                      onClick={removeLogo}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            </Field>
          </section>

          <ReelStylePicker
            input={input}
            photos={photos}
            logo={logo}
            paused={busy}
            onChange={(patch) => {
              set(patch);
              saveStyle({ template: form.template, design: form.design, ...patch });
            }}
          />

          {busy ? (
            <div className="space-y-3" role="status">
              <Progress value={progress} />
              <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span>Making your reel… {progress}%. Keep this page open.</span>
                <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Button
                type="submit"
                disabled={!!todo}
                className="w-full gap-2"
                aria-describedby="pr-todo"
              >
                <Clapperboard className="h-4 w-4" />
                {made ? "Make it again" : "Make reel"}
              </Button>
              <p id="pr-todo" className="text-center text-xs text-muted-foreground">
                {todo ?? "No credits used. Your photos stay on this device."}
              </p>
            </div>
          )}
        </form>
      </Card>

      <aside ref={result} className="scroll-mt-20 space-y-4 lg:sticky lg:top-20">
        <div className="glass space-y-4 rounded-2xl p-5">
          <h2 className="font-semibold">Your reel</h2>
          {made ? (
            <>
              <video
                key={made.url}
                src={made.url}
                controls
                playsInline
                className="aspect-[9/16] w-full rounded-xl bg-black"
              />
              {made.soundMissing && (
                <p className="text-xs text-amber-400">
                  This browser can't add sound, so the video is silent. Use Chrome on Windows, Mac
                  or Android for sound.
                </p>
              )}
              <Button
                className="w-full gap-2"
                onClick={() => saveBlob(made.blob, `${safeName(made.title, "product")}-reel.mp4`)}
              >
                <Download className="h-4 w-4" /> Download MP4
              </Button>
              <Button
                variant="outline"
                className="w-full gap-2"
                disabled={saving || made.saved}
                onClick={() => void save()}
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FolderPlus className="h-4 w-4" />
                )}
                {made.saved ? "Saved to Library" : "Save to Library"}
              </Button>
            </>
          ) : (
            <div className="grid aspect-[9/16] w-full place-items-center rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Your 9:16 reel shows here, ready to post.
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
