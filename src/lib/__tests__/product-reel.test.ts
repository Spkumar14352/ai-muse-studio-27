import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  cleanDesign,
  cleanInput,
  contrast,
  contrastOnWhite,
  DEFAULT_DESIGN,
  DESIGN_OPTIONS,
  letters,
  missing,
  money,
  palette,
  pickTemplate,
  planScenes,
  readable,
  type ReelInput,
} from "@/lib/product-reel/plan";

const ok: ReelInput = {
  title: "Black Shirt",
  price: 591,
  currency: "INR",
  hook: "One shirt",
  headline: "All Black",
  points: ["100% Cotton", "", "Slim Fit"],
  brand: "My Store",
  site: "https://www.mystore.com/",
  color: "#ea580c",
  template: "auto",
  design: DEFAULT_DESIGN,
};

describe("pickTemplate", () => {
  it.each([
    ["Black Mens Slim Fit Casual Shirt", 4, "fashion"],
    ["Wireless Bluetooth Mouse", 4, "detail"],
    ["Travel Duffel Bag", 4, "price"],
    ["Black Mens Slim Fit Casual Shirt", 2, "price"],
    ["Light Blue Cotton Shirt", 4, "fashion"],
    ["Bottle Green Silk Saree", 4, "fashion"],
    ["Cream Cotton Kurti", 4, "fashion"],
    ["Steel Water Bottle", 4, "detail"],
    ["LED Light", 4, "detail"],
    ["Vitamin C Face Cream", 4, "detail"],
    ["Something new", 1, "detail"],
    ["Orange Case for iPhone 17", 1, "detail"],
  ])("%s with %i photos uses %s", (title, n, want) => {
    expect(pickTemplate(title, n)).toBe(want);
  });
});

describe("cleanInput", () => {
  it("tidies the site, drops empty points and bad prices", () => {
    const c = cleanInput(ok);
    expect(c.site).toBe("mystore.com");
    expect(c.points).toEqual(["100% Cotton", "Slim Fit"]);
    expect(cleanInput({ ...ok, price: 0 }).price).toBeNull();
    expect(cleanInput({ ...ok, price: Number.NaN }).price).toBeNull();
  });
  it("never shows a cut-off web address or brand", () => {
    const site = (s: string) => cleanInput({ ...ok, site: s }).site;
    expect(site(" https://www.yourstore.com/collections/summer-sale-2027")).toBe("yourstore.com");
    expect(site("yourstore.com/shirts")).toBe("yourstore.com/shirts");
    expect(missing({ ...ok, site: `${"a".repeat(40)}.com` }, 1)).toMatch(/web address/);
    expect(missing({ ...ok, brand: "b".repeat(30) }, 1)).toMatch(/brand name/);
  });
  it("says what is missing, one thing at a time", () => {
    expect(missing(ok, 0)).toMatch(/photo/);
    expect(missing({ ...ok, hook: "  " }, 1)).toMatch(/hook/);
    expect(missing({ ...ok, price: null, site: "" }, 1)).toBeNull();
  });
});

describe("text and colour", () => {
  it("formats prices", () => {
    expect(money(123456, "INR")).toBe("₹1,23,456");
    expect(money(19.5, "USD")).toBe("$19.50");
  });
  it("never splits Telugu or Hindi signs from their letter", () => {
    expect(letters("చొక్కా").join("")).toBe("చొక్కా");
    expect(letters("కి")).toHaveLength(1);
    expect(letters("कि")).toHaveLength(1);
  });
  it("deepens pale colours and leaves strong ones alone", () => {
    for (const c of ["#ffffff", "#ffee00", "#9be7ff", "junk"])
      expect(contrastOnWhite(readable(c))).toBeGreaterThanOrEqual(3.4);
    expect(readable("#111b35")).toBe("#111b35");
  });
});

describe("style choices", () => {
  const plan = (d: object, photos = 4, more: Partial<ReelInput> = {}) =>
    planScenes({ ...ok, ...more, design: { ...DEFAULT_DESIGN, ...d } }, photos);
  it("follows the style until the user picks a scene", () => {
    expect(plan({})).toMatchObject({ opening: "reveal", showcase: "orbit", priceScene: "cover" });
    expect(plan({ opening: "jump", showcase: "none", priceScene: "phone" })).toMatchObject({
      opening: "jump",
      showcase: "none",
      priceScene: "phone",
    });
  });
  it("never plans a scene the photos or price can't fill", () => {
    expect(plan({ opening: "jump", showcase: "orbit" }, 1)).toMatchObject({
      opening: "zoom",
      showcase: "none",
    });
    expect(plan({ priceScene: "paper" }, 4, { price: null }).priceScene).toBe("none");
    expect(plan({ priceScene: "cover" }, 4, { price: null }).priceScene).toBe("cover");
  });
  it("repairs a broken saved style", () => {
    expect(cleanDesign(null)).toEqual(DEFAULT_DESIGN);
    expect(cleanDesign({ look: "night", transition: "explode", x: 1 })).toEqual({
      ...DEFAULT_DESIGN,
      look: "night",
    });
  });
  it("keeps words readable on every look with any brand colour", () => {
    for (const { value } of DESIGN_OPTIONS.look)
      for (const c of ["#ffee00", "#000000", "#111b35", "#ff0000", "#9be7ff", "#808080"]) {
        const p = palette(value, readable(c));
        for (const back of p.back.slice(0, 2)) {
          expect(contrast(p.big, back)).toBeGreaterThanOrEqual(3);
          expect(contrast(p.text, back)).toBeGreaterThanOrEqual(3);
        }
      }
  });
});

it("checks the signed-in user's plan on the server", () => {
  const src = readFileSync("src/lib/product-reel.functions.ts", "utf8");
  expect(src).toContain("requireSupabaseAuth");
  expect(src).toContain('assertFeature(context.userId, "promo_videos")');
});
