// In-app confirmation dialog (replaces the browser's window.confirm popup).
// Usage: if (!(await confirmDialog({ title, body, confirmLabel, tone: "danger" }))) return;
// <ConfirmHost /> is mounted once in App.
import { useEffect, useRef, useState, type ReactNode } from "react";

export type ConfirmOptions = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
};
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let open: ((p: Pending) => void) | null = null;

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!open) { resolve(window.confirm(opts.title)); return; }   // host not mounted (should not happen)
    open({ ...opts, resolve });
  });
}

export function ConfirmHost() {
  const [p, setP] = useState<Pending | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { open = setP; return () => { open = null; }; }, []);
  useEffect(() => {
    if (!p) return;
    const prev = document.activeElement as HTMLElement | null;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(false); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p]);
  const close = (ok: boolean) => { if (!p) return; p.resolve(ok); setP(null); };
  if (!p) return null;
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="modal-box confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
        <h2 id="confirm-title">{p.title}</h2>
        {p.body && <div id="confirm-body" className="muted">{p.body}</div>}
        <div className="actions">
          <button onClick={() => close(false)}>{p.cancelLabel ?? "Cancel"}</button>
          <button ref={okRef} className={p.tone === "danger" ? "danger" : "primary"} onClick={() => close(true)}>{p.confirmLabel ?? "Confirm"}</button>
        </div>
      </div>
    </div>
  );
}
