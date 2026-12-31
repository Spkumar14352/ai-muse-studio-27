// Ctrl/⌘ K: jump to any page or run a common action from the keyboard.
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";

export type Command = { id: string; label: string; group: string; icon: IconName; words?: string; run: () => void };

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setQ(""); setAt(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);
  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    // Match the start of words, so "or" finds Orders rather than every "Store".
    return commands.filter((c) => {
      const hay = ` ${c.label} ${c.group} ${c.words ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(` ${w}`));
    });
  }, [q, commands]);
  useEffect(() => { ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [at, hits]);
  const run = (c: Command | undefined) => { if (c) { onClose(); c.run(); } };

  return (
    <dialog ref={ref} className="palette" aria-label="Command menu" onClose={onClose}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette-box">
        <label className="palette-input"><Icon name="search" />
          <input autoFocus value={q} placeholder="Go to a page or run an action" role="combobox" aria-expanded="true" aria-controls="palette-list"
            aria-activedescendant={hits[at] ? `cmd-${hits[at].id}` : undefined} aria-label="Search commands"
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(hits.length - 1, i + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
              if (e.key === "Enter") { e.preventDefault(); run(hits[at]); }
            }} />
          <kbd>Esc</kbd>
        </label>
        <div className="palette-list" id="palette-list" role="listbox">
          {hits.map((c, i) => (
            <div key={c.id}>
              {(i === 0 || hits[i - 1].group !== c.group) && <div className="palette-group">{c.group}</div>}
              <div id={`cmd-${c.id}`} role="option" aria-selected={i === at} className="palette-item"
                onMouseMove={() => setAt(i)} onClick={() => run(c)}><Icon name={c.icon} size={16} />{c.label}</div>
            </div>
          ))}
          {!hits.length && <p className="muted palette-empty">Nothing matches “{q}”.</p>}
        </div>
      </div>
    </dialog>
  );
}
