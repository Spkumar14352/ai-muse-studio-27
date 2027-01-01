// Product Reel Maker: pure helpers (no canvas, no DOM), shared by the page,
// the renderer and the tests.

export type ReelTemplate = "fashion" | "detail" | "price";
export type ReelTemplateChoice = ReelTemplate | "auto";

export const REEL_TEMPLATES: { value: ReelTemplateChoice; label: string }[] = [
  { value: "auto", label: "Auto (picks for you)" },
  { value: "fashion", label: "Fashion: reveal, every angle, magazine cover" },
  { value: "detail", label: "Detail: zoom, checklist, phone" },
  { value: "price", label: "Price: photo jump, checklist, paper price" },
];

export const REEL_LIMITS = {
  photos: 6,
  title: 80,
  hook: 40,
  headline: 18,
  point: 18,
  brand: 24,
  site: 32,
} as const;

export const CURRENCIES = [
  { value: "INR", label: "₹ INR" },
  { value: "USD", label: "$ USD" },
  { value: "EUR", label: "€ EUR" },
  { value: "GBP", label: "£ GBP" },
  { value: "AED", label: "AED" },
] as const;

export type ReelInput = {
  title: string;
  /** null = no price scenes. */
  price: number | null;
  currency: string;
  hook: string;
  headline: string;
  points: string[];
  brand: string;
  /** Website or @handle typed on the last scene. Empty = skipped. */
  site: string;
  color: string;
  template: ReelTemplateChoice;
};

const DETAIL =
  /keyboard|mouse|earphone|headphone|earbud|speaker|charger|cable|\bcase\b|power ?bank|tawa|\bpan\b|cooker|kettle|flask|bottle|dispenser|lunch ?box|\bclock\b|lamp|light\b|kitchen|trimmer|phone|laptop|camera|serum|cream|perfume/;
const FASHION =
  /shirt|hoodie|jacket|sweater|jeans?\b|jegging|legging|trouser|pants?\b|kurt[ai]|saree|dress|gown|\btop\b|co.?ord|lehenga|jewell|necklace|earring|\bring\b|watch|shoe|sandal|heels|handbag|hand bag|sunglass|\bcap\b/;

/** Colours that share a word with a product: "light blue shirt", "bottle green saree", "cream kurti". */
const COLOUR_WORDS =
  /\b(?:bottle green|camel|(?:light|cream|lime|sky|dark)[ -](?=(?:sky |navy |olive )?(?:blue|green|pink|grey|gray|brown|yellow|purple|red|orange|white|black|beige|peach)\b))|\bcream\b(?=.*(?:shirt|saree|kurt|dress|gown|top\b|pant|trouser|lehenga|hoodie|jacket|shoe|bag))/g;

/** Picks the look from the product name. Looks that need several photos are skipped when there are too few. */
export function pickTemplate(title: string, photos: number): ReelTemplate {
  const t = title.toLowerCase().replace(COLOUR_WORDS, " ");
  if (DETAIL.test(t)) return "detail";
  if (photos >= 3 && FASHION.test(t)) return "fashion";
  return photos >= 2 ? "price" : "detail";
}

const clip = (s: string, n: number) =>
  Array.from(s.replace(/\s+/g, " ").trim()).slice(0, n).join("");

/** A web address people can type: no https://, and only the domain when the full link is too long to show. */
export function shortSite(raw: string): string {
  const s = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "");
  return Array.from(s).length <= REEL_LIMITS.site ? s : s.split(/[/?#]/)[0];
}

/** Trims every field to what fits on screen. */
export function cleanInput(i: ReelInput): ReelInput {
  return {
    ...i,
    title: clip(i.title, REEL_LIMITS.title),
    hook: clip(i.hook, REEL_LIMITS.hook),
    headline: clip(i.headline, REEL_LIMITS.headline),
    points: i.points
      .map((p) => clip(p, REEL_LIMITS.point))
      .filter(Boolean)
      .slice(0, 3),
    brand: clip(i.brand, REEL_LIMITS.brand),
    site: clip(shortSite(i.site), REEL_LIMITS.site),
    price: i.price !== null && Number.isFinite(i.price) && i.price > 0 ? i.price : null,
    color: readable(i.color),
  };
}

/** What still has to be filled in, in plain words, or null when ready. */
export function missing(i: ReelInput, photos: number): string | null {
  const c = cleanInput(i);
  if (!photos) return "Add at least one product photo.";
  if (!c.title) return "Add the product name.";
  if (!c.hook) return "Add a hook line.";
  if (!c.headline) return "Add the big words.";
  if (!c.points.length) return "Add at least one selling point.";
  if (!c.brand) return "Add your brand name.";
  if (Array.from(i.brand.trim()).length > REEL_LIMITS.brand)
    return `Shorten the brand name to ${REEL_LIMITS.brand} letters.`;
  if (Array.from(shortSite(i.site)).length > REEL_LIMITS.site)
    return `Use a web address of up to ${REEL_LIMITS.site} letters.`;
  return null;
}

export function money(n: number, currency: string): string {
  const whole = Number.isInteger(n);
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(n);
}

/** Arabic, Urdu and Hebrew join their letters and run right to left, so they are always drawn whole. */
export const isRtl = (s: string) => /[\u0590-\u08FF\uFB1D-\uFEFC]/.test(s);

/** Letters as people read them, so Telugu and Hindi signs are never split from their letter. */
export function letters(s: string): string[] {
  const S = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  return S
    ? Array.from(new S(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment)
    : Array.from(s);
}

type RGB = [number, number, number];
const DEFAULT_COLOR = "#ea580c";
function rgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = parseInt(m ? m[1] : DEFAULT_COLOR.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(",")},${a})`;
const toHex = (c: RGB) =>
  `#${c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
/** Moves a colour towards white (t > 0) or black (t < 0). */
export const shade = (hex: string, t: number) =>
  toHex(rgb(hex).map((v) => (t > 0 ? v + (255 - v) * t : v * (1 + t))) as RGB);

export function contrastOnWhite(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
/** Pale brand colours are deepened until the big words can be read on the white set. */
export function readable(hex: string): string {
  let c = toHex(rgb(hex));
  for (let i = 0; i < 24 && contrastOnWhite(c) < 3.4; i++) c = shade(c, -0.08);
  return c;
}
