// Remembers the last photo reel style in this browser.
import { REEL_TEMPLATES, cleanDesign, type ReelDesign, type ReelTemplateChoice } from "./plan";

export type Style = { template: ReelTemplateChoice; design: ReelDesign };
const KEY = "cf-photo-reel-style";

export function readSavedStyle(): Style | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!raw) return null;
    const known = REEL_TEMPLATES.find((t) => t.value === raw.template);
    return { template: known?.value ?? "auto", design: cleanDesign(raw.design) };
  } catch {
    return null;
  }
}
export function saveStyle(s: Style) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}
