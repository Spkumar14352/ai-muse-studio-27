// Dark by default; the owner's choice is remembered on this device. index.html applies it before first paint.
import { useCallback, useState } from "react";
export type Theme = "dark" | "light";

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"));
  const toggle = useCallback(() => {
    const next: Theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "light" ? "#f4f7fb" : "#0a111c");
    try { localStorage.setItem("hq-theme", next); } catch { /* private mode: applies to this visit only */ }
    setTheme(next);
  }, []);
  return [theme, toggle];
}
