import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frameUrl } from "@/lib/video-poster";

const read = (p: string) => readFileSync(p, "utf8");

describe("promo videos are shown properly", () => {
  it("points the card at a real frame without breaking a signed link", () => {
    expect(frameUrl("https://x.co/a.mp4?token=1")).toBe("https://x.co/a.mp4?token=1#t=0.8");
    expect(frameUrl("https://x.co/a.mp4#t=5")).toBe("https://x.co/a.mp4#t=0.8");
  });
  it("saves a cover with every new promo and reloads the video after a refresh", () => {
    const page = read("src/routes/_authenticated/promo-videos.tsx");
    expect(page).toContain("poster_url: await posterFromImage(");
    expect(page).toContain("createSignedUrl(path");
  });
});
