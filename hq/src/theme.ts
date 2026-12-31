// Dark by default. "System" follows the device. index.html applies the choice before first paint.
import { useCallback, useEffect, useState } from "react";
export type ThemeChoice = "dark" | "light" | "system";
const media = () => window.matchMedia("(prefers-color-scheme: light)");

function saved(): ThemeChoice {
  try { const v = localStorage.getItem("hq-theme"); return v === "light" || v === "system" ? v : "dark"; } catch { return "dark"; }
}
function apply(choice: ThemeChoice) {
  const theme = choice === "system" ? (media().matches ? "light" : "dark") : choice;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f1f5f9" : "#0b1120");
}

export function useTheme(): [ThemeChoice, (next: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(saved);
  useEffect(() => {
    apply(choice);
    if (choice !== "system") return;
    const m = media(), follow = () => apply("system");
    m.addEventListener("change", follow); return () => m.removeEventListener("change", follow);
  }, [choice]);
  const pick = useCallback((next: ThemeChoice) => {
    try { localStorage.setItem("hq-theme", next); } catch { /* private mode: applies to this visit only */ }
    setChoice(next);
  }, []);
  return [choice, pick];
}
