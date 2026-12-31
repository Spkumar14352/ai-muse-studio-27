// Overview: the whole business on one screen, then where to act.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Metrics } from "./types";
import { ago, count, rupees } from "./format";
import { DayChart } from "./charts";
import { NeedsYou, TodayRow } from "./Dashboard";
import { fetchPortfolio, istToday, type PortfolioData } from "./Portfolio";
import { reportsApi } from "./Reports";
import { needsYou } from "./needs-you";
import { connections, opsNeeds, type Ops } from "./ops";
import { businessArg, PRODUCT_KEYS, PRODUCT_META, productArg, salesFilter, type SalesFilter, type Scope, type StoreProductRef } from "./product-scope";
import { PRODUCTS } from "./marketing-profile";
import { supabase } from "./supabase";
import { Icon, type IconName } from "./icons";
import { Card, Mark, Status } from "./ui";

type Go = (path: string) => void;
type Totals = { range: PortfolioData; before: PortfolioData; today: PortfolioData; month: PortfolioData };
type Day = { date: string; business_id: string; gross_paise: number };
const inr = (p: number) => rupees(p / 100);

export function Executive({ m, metricsFailed, ops, days, scope, setScope, filter, store, name, go, refreshed }: {
  m: Metrics | null; metricsFailed: boolean; ops: Ops; days: number; scope: Scope; setScope: (s: Scope) => void; filter: SalesFilter; store: StoreProductRef[] | null; name: string | null; go: Go; refreshed: number;
}) {
  const [t, setT] = useState<Totals | null>(null);
  const [daily, setDaily] = useState<Day[] | null>(null);
  const [byProduct, setByProduct] = useState<Partial<Record<string, number>>>({});
  const [error, setError] = useState<string | null>(null);
  const shown = useRef("");

  useEffect(() => {
    if (!refreshed) return; // products and numbers are still arriving; the first load follows
    let alive = true;
    // Clear old figures when the question changes, but keep them on screen during a refresh.
    const key = `${scope}:${days}`;
    if (shown.current !== key) { setT(null); setDaily(null); shown.current = key; }
    setError(null);
    if (filter.kind === "none") return;
    const b = businessArg(filter), p = productArg(filter);
    const from = istToday(-(days - 1)), to = istToday();
    void Promise.all([
      fetchPortfolio(from, to, "live", b, p), fetchPortfolio(istToday(-(2 * days - 1)), istToday(-days), "live", b, p),
      fetchPortfolio(to, to, "live", b, p), fetchPortfolio(`${to.slice(0, 8)}01`, to, "live", b, p),
      // The daily series is stored per business, not per product.
      p ? Promise.resolve(null) : supabase.rpc("hq_daily", { p_from: from, p_to: to, p_env: "live", p_business: b }),
    ]).then(([range, before, today, month, d]) => {
      if (!alive) return;
      if (d?.error) throw new Error(d.error.message);
      setT({ range, before, today, month }); setDaily(d ? (d.data ?? []) as Day[] : []);
    }).catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
    // `filter` is derived from scope and the products loaded with each refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, days, refreshed]);

  useEffect(() => {
    if (!store || !refreshed) return;
    let alive = true;
    void Promise.all(PRODUCT_KEYS.map(async (k) => {
      const f = salesFilter(k, store);
      if (f.kind === "none") return [k, undefined] as const;
      return [k, (await fetchPortfolio(istToday(-(days - 1)), istToday(), "live", businessArg(f), productArg(f))).totals.gross_paise] as const;
    })).then((rows) => { if (alive) setByProduct(Object.fromEntries(rows)); }).catch(() => { /* the KPI row reports the error */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, refreshed]);

  const chart = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const r of daily ?? []) byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.gross_paise / 100);
    return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, a]) => ({ date, a }));
  }, [daily]);
  const none = filter.kind === "none";
  const loading = !t && !error && !none;
  const blank = none ? "—" : error ? "—" : "…";
  const activeProducts = store?.filter((p) => p.is_active && p.show_in_store).length;
  const kpis: Array<{ icon: IconName; color: string; label: string; value: string; note: string; now?: number; before?: number; to: string }> = [
    { icon: "profit", color: "var(--good)", label: `Total revenue, ${days} days`, value: t ? inr(t.range.totals.gross_paise) : blank,
      note: t ? `${inr(t.today.totals.gross_paise)} today, ${inr(t.month.totals.gross_paise)} this month` : none ? "No sales source yet" : "", now: t?.range.totals.gross_paise, before: t?.before.totals.gross_paise, to: "/commerce/revenue" },
    { icon: "bag", color: "var(--series-1)", label: `Paid orders, ${days} days`, value: t ? count(t.range.totals.paid_orders) : blank,
      note: t ? `${inr(t.range.totals.refunds_paise)} refunded` : none ? "No sales source yet" : "", now: t?.range.totals.paid_orders, before: t?.before.totals.paid_orders, to: "/commerce/orders" },
    { icon: "product", color: "#a855f7", label: "Active store products", value: store ? count(activeProducts ?? 0) : "…", note: store ? `${count(store.length)} in the catalogue` : "", to: "/commerce/products" },
    { icon: "reel", color: "var(--warn)", label: "Reels awaiting approval", value: ops.reels ? count(ops.reels.pending) : ops.reels === null ? "—" : "…",
      note: ops.reels ? `${count(ops.reels.unreviewed)} finished, not reviewed yet` : ops.reels === null ? "Couldn't be checked" : "", to: "/publishing/approvals" },
  ];
  const needs = [...(m ? needsYou(m) : []), ...opsNeeds(ops)].sort((a, b) => RANK[a.tone] - RANK[b.tone]);

  return (
    <main className="grid">
      {error && <div className="alert">Couldn't load revenue: {error}</div>}
      <section className="kpis" aria-label="Key numbers">
        {kpis.map((k) => (
          <button key={k.label} className="kpi" onClick={() => go(k.to)}>
            <span className="kpi-icon" style={{ color: k.color }}><Icon name={k.icon} size={19} /></span>
            <span className="kpi-label">{k.label}</span>
            <span className="kpi-value">{k.value}</span>
            <span className="muted small">{k.now !== undefined && k.before !== undefined && <Change now={k.now} before={k.before} days={days} />}{k.note}</span>
          </button>
        ))}
      </section>
      <section className="lead">
        <Card icon="bars" title="Revenue by day" sub={scope === "all" ? "All businesses, live payments" : PRODUCTS[scope]}>
          {loading ? <div className="skel chart" /> : none ? <NoSource scope={scope} /> : filter.kind === "product" ? <p className="muted">Daily figures are recorded per business, not per product. See each sale in <button className="link" onClick={() => go("/commerce/payments")}>Payments</button>.</p>
            : error ? <p className="muted">Not available right now.</p> : <DayChart rows={chart} a="Revenue" />}
        </Card>
        {m ? <NeedsYou needs={needs} name={name} go={go} /> : metricsFailed ? <Card icon="inbox" title="Needs you"><p className="muted">Couldn't be checked. Use Try again above.</p></Card> : <div className="skel tall" />}
      </section>
      <section className="two">
        <Card icon="portfolio" title="Product portfolio" sub={`Revenue in the last ${days} days. Select one to filter HQ.`}>
          <ul className="rows">{PRODUCT_KEYS.map((k) => {
            const f = store ? salesFilter(k, store) : null;
            return (
              <li key={k}><button aria-pressed={scope === k} onClick={() => { setScope(scope === k ? "all" : k); window.scrollTo(0, 0); }}>
                <Mark icon={PRODUCT_META[k].icon} color={PRODUCT_META[k].color} />
                <span><b>{PRODUCTS[k]}</b><span className="muted small">{PRODUCT_META[k].type}</span></span>
                <span className="row-value">{!f ? "…" : f.kind === "none" ? <span className="muted small">No sales source</span> : byProduct[k] === undefined ? "…" : inr(byProduct[k]!)}</span>
                {scope === k ? <Icon name="check" size={16} /> : <Icon name="arrow" size={15} />}
              </button></li>
            );
          })}</ul>
        </Card>
        <Card icon="gauge" title="Connections and health" sub={m ? `Checked ${ago(m.generated_at)}` : undefined}>
          <ul className="rows">{connections(m, ops, metricsFailed).map((c) => (
            <li key={c.id}><button onClick={() => go(c.to)}>
              <span className="row-icon"><Icon name={c.icon} size={17} /></span>
              <span><b>{c.name}</b><span className="muted small">{c.detail}</span></span>
              <Status tone={c.tone}>{c.status}</Status>
              <Icon name="arrow" size={15} />
            </button></li>
          ))}</ul>
        </Card>
      </section>
    </main>
  );
}
const RANK = { bad: 0, warn: 1, good: 2 } as const;

function Change({ now, before, days }: { now: number; before: number; days: number }) {
  const c = before ? Math.round(((now - before) / before) * 100) : 0;
  if (!c) return null;
  return <span className={`delta ${c > 0 ? "up" : "down"}`} title={`Compared with the ${days} days before`}>{c > 0 ? "↑" : "↓"} {Math.abs(c)}%</span>;
}
export function NoSource({ scope }: { scope: Scope }) {
  return (
    <div className="empty"><Icon name="plug" size={22} /><b>{scope === "all" ? "Sales" : PRODUCTS[scope]} has no sales source yet</b>
      <span className="muted">When it sells through your store, or you connect its payments, the numbers appear here.</span></div>
  );
}

// ---------- Daily summary ----------
export function Summary({ m }: { m: Metrics | null }) {
  const [date, setDate] = useState(istToday(-1));
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setText(null); setError(null);
    void reportsApi<{ text: string }>("preview", { date }).then((r) => { if (alive) setText(r.text); }).catch((e: Error) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [date]);
  return (
    <main className="grid">
      {m ? <><h2 className="section">CreatorFlow AI today</h2><TodayRow m={m} /></> : <div className="skel" />}
      <Card icon="calendar" title="Business report" sub="Every business, live payments only. The same text as your Telegram report. Opening it here sends nothing."
        right={<input type="date" value={date} max={istToday()} onChange={(e) => { if (e.target.value) setDate(e.target.value); }} aria-label="Report date" />}>
        {error ? <p className="tone-bad">Couldn't prepare the report: {error}</p> : text === null ? <div className="skel chart" /> : <pre className="report-preview">{text}</pre>}
      </Card>
    </main>
  );
}
