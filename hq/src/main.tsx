import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import { App } from "./App";
import "./styles.css";

// After a new deploy, a tab left open asks for page files that no longer exist. Reload once to pick up the new version.
window.addEventListener("vite:preloadError", (e) => {
  const last = Number(sessionStorage.getItem("hq-reloaded") ?? 0);
  if (Date.now() - last < 30_000) return;
  e.preventDefault();
  sessionStorage.setItem("hq-reloaded", String(Date.now()));
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
