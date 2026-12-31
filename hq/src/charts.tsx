// Small hand-built SVG/HTML charts: thin marks, one axis, recessive grid,
// hover tooltips, and a table fallback via the parent sections.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { rupees, shortDate, featureName, count } from "./format";

type Tip = { x: number; y: number; body: ReactNode } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div>;
}

/** Revenue vs AI cost. */
export function RevenueCostChart({ daily }: { daily: Array<{ date: string; revenue: number; ai_cost: number }> }) {
  return <DayChart rows={daily.map((d) => ({ date: d.date, a: d.revenue, b: d.ai_cost }))} a="Revenue" b="AI cost" diff="Profit" />;
}

/** One or two ₹ amounts per day on one axis: bars per day, or the running total as lines. */
export function DayChart({ rows: daily, a, b, diff }: { rows: Array<{ date: string; a: number; b?: number }>; a: string; b?: string; diff?: string }) {
  const [mode, setMode] = useState<"daily" | "total">("daily");
  const [at, setAt] = useState<number | null>(null);
  const [ref, W] = useWidth(720);
  let sa = 0, sb = 0;
  const rows = daily.map((d) => (mode === "daily" ? { date: d.date, a: d.a, b: d.b ?? 0 } : { date: d.date, a: (sa += d.a), b: (sb += d.b ?? 0) }));
  const H = W > 520 ? 280 : 200, L = 46, B = 26, T = 10, R = 8;
  const nice = niceMax(Math.max(1, ...rows.map((d) => Math.max(d.a, d.b))));
  const slot = (W - L - R) / Math.max(1, rows.length);
  const bw = b ? Math.max(2, Math.min(10, slot / 2 - 2)) : Math.max(3, Math.min(18, slot - 3));
  const y = (v: number) => T + (H - T - B) * (1 - v / nice);
  const cx = (i: number) => L + slot * i + slot / 2;
  const labelEvery = Math.ceil(rows.length / Math.max(3, Math.floor(W / 90)));
  const line = (k: "a" | "b") => rows.map((d, i) => `${cx(i)},${y(d[k])}`).join(" ");
  const hit = at !== null ? rows[at] : undefined;

  return (
    <div className="chart-wrap" ref={ref} onPointerLeave={() => setAt(null)}>
      <div className="legend">
        {b && <><span><i style={{ background: "var(--series-1)" }} />{a}</span><span><i style={{ background: "var(--series-2)" }} />{b}</span></>}
        <div className="seg mini" role="group" aria-label="Chart type">
          <button className={mode === "daily" ? "on" : ""} aria-pressed={mode === "daily"} onClick={() => setMode("daily")}>Per day</button>
          <button className={mode === "total" ? "on" : ""} aria-pressed={mode === "total"} onClick={() => setMode("total")}>Running total</button>
        </div>
      </div>
      <div className="plot">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${mode === "daily" ? "Daily" : "Running total of"} ${a}${b ? ` and ${b}` : ""} in rupees`}>
          {[0, nice / 2, nice].map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="gridline" />
              <text x={L - 6} y={y(t) + 4} className="axis" textAnchor="end">{compactInr(t)}</text>
            </g>
          ))}
          {hit && mode === "daily" && <rect x={L + slot * at!} y={T} width={slot} height={H - T - B} className="hit" />}
          {mode === "daily" ? rows.map((d, i) => (
            <g key={d.date}>
              {d.a > 0 && <path d={bar(b ? cx(i) - bw - 1 : cx(i) - bw / 2, y(d.a), bw, y(0))} fill="var(--series-1)" />}
              {d.b > 0 && <path d={bar(cx(i) + 1, y(d.b), bw, y(0))} fill="var(--series-2)" />}
            </g>
          )) : <>
            <polyline points={line("a")} className="trend" stroke="var(--series-1)" />
            {b && <polyline points={line("b")} className="trend" stroke="var(--series-2)" />}
            {hit && <>
              <line x1={cx(at!)} x2={cx(at!)} y1={T} y2={y(0)} className="baseline" />
              <circle cx={cx(at!)} cy={y(hit.a)} r={4} fill="var(--series-1)" className="marker" />
              {b && <circle cx={cx(at!)} cy={y(hit.b)} r={4} fill="var(--series-2)" className="marker" />}
            </>}
          </>}
          {rows.map((d, i) => i % labelEvery === 0 && <text key={d.date} x={cx(i)} y={H - 8} className="axis" textAnchor="middle">{shortDate(d.date)}</text>)}
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="baseline" />
          <rect x={L} y={0} width={Math.max(0, W - L - R)} height={H} fill="transparent"
            onPointerMove={(e) => setAt(Math.max(0, Math.min(rows.length - 1, Math.floor((e.nativeEvent.offsetX - L) / slot))))} />
        </svg>
        {hit && (
          <div className="tip" style={{ left: cx(at!), top: 4, transform: at! > rows.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}>
            <b>{mode === "total" ? "Up to " : ""}{shortDate(hit.date)}</b>
            <div>{a} {rupees(hit.a)}</div>{b && <div>{b} {rupees(hit.b)}</div>}{b && diff && <div>{diff} {rupees(hit.a - hit.b)}</div>}
          </div>
        )}
      </div>
      <details className="small"><summary className="muted">Show as table</summary>
        <table className="compact"><thead><tr><th>Date</th><th className="num">{a}</th>{b && <th className="num">{b}</th>}</tr></thead>
          <tbody>{rows.map((d) => <tr key={d.date}><td>{shortDate(d.date)}</td><td className="num">{rupees(d.a)}</td>{b && <td className="num">{rupees(d.b)}</td>}</tr>)}</tbody></table>
      </details>
    </div>
  );
}

/** Bar with a rounded top and a square foot on the baseline. */
function bar(x: number, top: number, w: number, base: number) {
  const t = Math.min(top, base - 1), r = Math.min(3, w / 2, base - t);
  return `M${x},${base}V${t + r}Q${x},${t} ${x + r},${t}H${x + w - r}Q${x + w},${t} ${x + w},${t + r}V${base}Z`;
}

/** Failures by feature × hour of day (IST), last 14 days. */
export function FailureHeatmap({ cells }: { cells: Array<{ action: string; hour: number; count: number }> }) {
  const [tip, setTip] = useState<Tip>(null);
  const actions = [...new Set(cells.map((c) => c.action))].sort();
  const max = Math.max(1, ...cells.map((c) => c.count));
  const at = new Map(cells.map((c) => [`${c.action}:${c.hour}`, c.count]));
  // One-hue sequential ramp (blue), set per theme in styles.css so "more" always stands out from the surface.
  const ramp = [1, 2, 3, 4, 5].map((n) => `var(--heat-${n})`);
  const color = (n: number) => ramp[Math.min(ramp.length - 1, Math.floor((n / max) * (ramp.length - 0.001)))];
  if (!actions.length) return <p className="muted">No failed or refunded generations in the last 14 days.</p>;

  return (
    <div className="chart-wrap heat" onMouseLeave={() => setTip(null)}>
      <div className="heat-grid" style={{ gridTemplateColumns: `120px repeat(24, minmax(10px, 1fr))` }}>
        <div />
        {Array.from({ length: 24 }, (_, h) => <div key={h} className="axis heat-h">{h % 3 === 0 ? h : ""}</div>)}
        {actions.map((a) => (
          <Row key={a} label={featureName(a)}>
            {Array.from({ length: 24 }, (_, h) => {
              const n = at.get(`${a}:${h}`) ?? 0;
              return (
                <div key={h} className="heat-cell" style={{ background: n ? color(n) : undefined }}
                  onMouseMove={(e) => setTip({ x: (e.currentTarget.offsetLeft ?? 0) + 14, y: (e.currentTarget.offsetTop ?? 0) - 34,
                    body: <><b>{featureName(a)}</b><div>{String(h).padStart(2, "0")}:00–{String(h).padStart(2, "0")}:59 IST</div><div>{count(n)} failed</div></> })} />
              );
            })}
          </Row>
        ))}
      </div>
      <div className="axis heat-foot"><span>Hour of day (IST)</span><span className="heat-key">Fewer {ramp.map((c) => <i key={c} style={{ background: c }} />)} More</span></div>
      <Tooltip tip={tip} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <><div className="heat-label" title={label}>{label}</div>{children}</>;
}

/** Funnel as horizontal bars, each step as a share of sign-ups. */
export function Funnel({ steps }: { steps: Array<{ label: string; value: number; note?: string }> }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <div className="funnel">
      {steps.map((s, i) => {
        const prev = i === 0 ? s.value : steps[i - 1].value;
        const conv = i === 0 || prev === 0 ? null : s.value / prev;
        return (
          <div key={s.label} className="funnel-row">
            <div className="funnel-label">{s.label}{s.note && <span className="muted"> · {s.note}</span>}</div>
            <div className="funnel-track"><div className="funnel-bar" style={{ width: `${Math.max(1.5, (s.value / top) * 100)}%` }} /></div>
            <div className="funnel-val">{count(s.value)}{conv !== null && <span className="muted"> ({Math.round(conv * 100)}%)</span>}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Tiny trend line for KPI tiles (no axes; the tile states the number). */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const W = 120, H = 28, max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * W},${H - 2 - (v / max) * (H - 4)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="spark" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function compactInr(v: number): string {
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(v % 1e5 ? 1 : 0)}L`;
  if (v >= 1e3) return `₹${(v / 1e3).toFixed(v % 1e3 ? 1 : 0)}k`;
  return `₹${Math.round(v)}`;
}

/** Container width in px, so charts draw at 1:1 scale (text never balloons). */
function useWidth(initial: number): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
