// Portfolio: every ProdX business in one view. All totals are computed on the server
// (hq_portfolio / hq_daily / hq_ledger_page, admin-only) so payments seen in two systems
// are counted once, test payments are kept apart, and missing data is shown as missing.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "./supabase";
import { confirmDialog } from "./confirm";
import { count } from "./format";
import { businessArg, productArg, type SalesFilter } from "./product-scope";
import { Icon, type IconName } from "./icons";

// ---------- types (mirror hq_portfolio's JSON) ----------
type Status = "ok" | "partial" | "not_tracked" | "not_entered" | "estimated" | "not_applicable";
type Money = { paise: number | null; status: Status; sales_without_fee?: number; note?: string; days_entered?: number; days_in_period?: number };
type Biz = {
  id: string; name: string; kind: string;
  revenue: { gross_paise: number; refunds_paise: number; net_paise: number; one_time_paise: number; addon_paise: number;
    credits_paise: number; subscription_paise: number; addon_refunds_paise: number; refund_dates: "ok" | "estimated" };
  orders: { paid: number; with_addon: number; main: number; subscription_payments: number; refunds: number; addon_attach_rate: number | null };
  payment_fees: Money; discounts: Money; advertising: Money; ai_usage: Money; other_costs: Money;
  net_after_known_costs_paise: number; cost_completeness: "complete" | "partial";
};
export type PortfolioData = {
  period: { from: string; to: string; timezone: string }; env: "live" | "test"; generated_at: string; fx_usd_inr: number;
  businesses: Biz[]; shared_costs: Money;
  totals: { gross_paise: number; refunds_paise: number; net_paise: number; addon_paise: number; subscription_paise: number;
    credits_paise: number; one_time_paise: number; paid_orders: number; refund_count: number };
  subscriptions: null | { active_by_plan: Array<{ plan: string; count: number }>; new_in_period: number; payment_issues: number;
    revenue_in_period_paise: number; mrr: { status: string; note?: string } };
  duplicates_suppressed: number; notes: string[];
};
type LedgerRow = {
  row_key: string; source_id: string; business_id: string; env: string; kind: "sale" | "refund" | "fee"; revenue_type: string | null;
  occurred_at: string; ist_date: string; amount_paise: number; product_ref: string | null; product_name: string | null;
  order_ref: string | null; payment_ref: string | null; date_estimated: boolean;
};
type Business = { id: string; name: string; kind: string; status: string; sort_order: number; notes: string | null };
type Cost = { id: string; business_id: string | null; cost_date: string; category: string; amount_paise: number; vendor: string | null; note: string | null; source: string };
type ProductRef = { id: string; name: string };

// ---------- helpers ----------
const inr = (p: number | null | undefined) =>
  p == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: Math.abs(p) % 100 ? 2 : 0 }).format(p / 100);
export const istToday = (shift = 0) => new Date(Date.now() + 5.5 * 3600e3 + shift * 86400e3).toISOString().slice(0, 10);
const monthStart = () => `${istToday().slice(0, 8)}01`;

/** A money figure that may be unavailable: never rendered as ₹0 unless it really is zero. */
export function Amount({ m }: { m: Money }): ReactNode {
  switch (m.status) {
    case "not_tracked": return <span className="badge" title={m.note ?? "This source doesn't record it"}>not tracked</span>;
    case "not_entered": return <span className="badge warn" title="Nothing entered for this period — add it under Costs">not entered</span>;
    case "not_applicable": return <span className="muted">n/a</span>;
    case "estimated": return <span title={m.note ?? "Estimate"}>≈ {inr(m.paise)} <span className="badge">estimate</span></span>;
    case "partial": {
      const why = m.days_in_period ? `entered for ${m.days_entered} of ${m.days_in_period} days` : m.sales_without_fee ? `${m.sales_without_fee} payment(s) have no fee recorded` : "incomplete";
      return <span title={why}>{inr(m.paise)} <span className="badge warn">{m.days_in_period ? `${m.days_entered}/${m.days_in_period} days` : "incomplete"}</span></span>;
    }
    default: return <>{inr(m.paise)}</>;
  }
}

export async function fetchPortfolio(from: string, to: string, env: "live" | "test" = "live", business: string | null = null, product: string | null = null): Promise<PortfolioData> {
  const { data, error } = await supabase.rpc("hq_portfolio", { p_from: from, p_to: to, p_env: env, p_business: business, p_product: product });
  if (error) throw new Error(error.message);
  return data as PortfolioData;
}

const PRESETS = [
  ["today", "Today"], ["yesterday", "Yesterday"], ["7", "7 days"], ["30", "30 days"], ["month", "This month"], ["custom", "Custom"],
] as const;
type Preset = (typeof PRESETS)[number][0];
function presetRange(p: Preset): [string, string] | null {
  switch (p) {
    case "today": return [istToday(), istToday()];
    case "yesterday": return [istToday(-1), istToday(-1)];
    case "7": return [istToday(-6), istToday()];
    case "30": return [istToday(-29), istToday()];
    case "month": return [monthStart(), istToday()];
    default: return null;
  }
}

function Card({ icon, title, sub, right, children }: { icon: IconName; title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header><div><h2><Icon name={icon} size={16} />{title}</h2>{sub && <span className="muted small">{sub}</span>}</div>{right}</header>
      {children}
    </section>
  );
}

// ---------- page ----------
export function Portfolio({ filter }: { filter: SalesFilter }) {
  const [preset, setPreset] = useState<Preset>(() => (localStorage.getItem("hq-pf-preset") as Preset) || "30");
  const [from, setFrom] = useState(() => presetRange("30")![0]);
  const [to, setTo] = useState(() => istToday());
  const [env, setEnv] = useState<"live" | "test">("live");
  const [business, setBusiness] = useState<string>(businessArg(filter) ?? "");
  const [product, setProduct] = useState<string>(productArg(filter) ?? "");
  useEffect(() => { setBusiness(businessArg(filter) ?? ""); setProduct(productArg(filter) ?? ""); }, [filter]);
  const [tab, setTab] = useState<"overview" | "ledger" | "costs" | "businesses">("overview");
  const [p, setP] = useState<PortfolioData | null>(null);
  const [daily, setDaily] = useState<Array<{ date: string; business_id: string; gross_paise: number; refunds_paise: number; net_paise: number }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [registry, setRegistry] = useState<Business[]>([]);
  const [products, setProducts] = useState<ProductRef[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { const r = presetRange(preset); if (r) { setFrom(r[0]); setTo(r[1]); } localStorage.setItem("hq-pf-preset", preset); }, [preset]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2400); return () => clearTimeout(t); }, [toast]);

  const loadRegistry = useCallback(async () => {
    const [b, pr] = await Promise.all([
      supabase.from("hq_businesses").select("*").order("sort_order"),
      supabase.from("pxs_products").select("id,name").order("display_order"),
    ]);
    setRegistry((b.data ?? []) as Business[]);
    setProducts((pr.data ?? []) as ProductRef[]);
  }, []);
  useEffect(() => { void loadRegistry(); }, [loadRegistry]);

  const request = useRef(0);
  const load = useCallback(async () => {
    const seq = ++request.current;
    setLoading(true);
    try {
      const [pf, d] = await Promise.all([
        fetchPortfolio(from, to, env, business || null, product || null),
        product ? Promise.resolve(null) : supabase.rpc("hq_daily", { p_from: from, p_to: to, p_env: env, p_business: business || null }),
      ]);
      if (seq !== request.current) return;
      if (d?.error) throw new Error(d.error.message);
      setP(pf); setDaily((d?.data ?? []) as typeof daily); setError(null);
    } catch (e) { if (seq === request.current) setError((e as Error).message); }
    if (seq === request.current) setLoading(false);
  }, [from, to, env, business, product]);
  useEffect(() => { setP(null); setDaily([]); void load(); return () => { ++request.current; }; }, [load]);

  return (
    <main className="grid">
      <section className="card filters" aria-label="Filters">
        <div className="controls">
          <div className="seg" role="group" aria-label="Period">
            {PRESETS.map(([k, l]) => <button key={k} className={preset === k ? "on" : ""} aria-pressed={preset === k} onClick={() => setPreset(k)}>{l}</button>)}
          </div>
          {preset === "custom" && <>
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
          </>}
          <select value={business} disabled={filter.kind !== "all"} onChange={(e) => { setBusiness(e.target.value); setProduct(""); }} aria-label="Business">
            <option value="">All businesses</option>
            {registry.filter((b) => b.status !== "archived").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Product" disabled={filter.kind !== "all" || (!!business && business !== "prodx-digital" && !products.length)}>
            <option value="">All products</option>
            {products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <div className="seg" role="group" aria-label="Payments">
            <button className={env === "live" ? "on" : ""} aria-pressed={env === "live"} onClick={() => setEnv("live")}>Live</button>
            <button className={env === "test" ? "on" : ""} aria-pressed={env === "test"} onClick={() => setEnv("test")}>Test</button>
          </div>
          <button onClick={() => void load()} disabled={loading} title="Refresh" aria-label="Refresh" className={`icon-btn ${loading ? "spin" : ""}`}><Icon name="refresh" size={16} /></button>
          <span className="muted small">{from === to ? from : `${from} → ${to}`} · IST</span>
        </div>
      </section>
      <nav className="subtabs" aria-label="Portfolio sections">
        {([["overview", "Overview", "portfolio"], ["ledger", "Transactions", "receipt"], ["costs", "Costs & ad spend", "wallet"], ["businesses", "Businesses", "building"]] as const).map(([k, l, icon]) => (
          <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}><Icon name={icon} size={15} />{l}</button>
        ))}
      </nav>
      {filter.kind !== "all" && <p className="muted small">Revenue and transactions follow the global product selector. Costs and business configuration are portfolio-wide.</p>}
      {env === "test" && <div className="alert info">Test mode: sandbox payments only. Never part of live totals or the Telegram report.</div>}
      {error && <div className="alert">Couldn't load the portfolio: {error}</div>}
      {tab === "overview" && p && <Overview p={p} daily={daily} registry={registry} productScoped={!!product} />}
      {tab === "ledger" && <Ledger from={from} to={to} env={env} business={business || null} product={product || null} registry={registry} />}
      {tab === "costs" && <Costs from={from} to={to} registry={registry} say={setToast} onChange={load} />}
      {tab === "businesses" && <Businesses registry={registry} products={products} say={setToast} reload={async () => { await loadRegistry(); await load(); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

// ---------- overview ----------
function Overview({ p, daily, registry, productScoped }: { productScoped: boolean; p: PortfolioData; daily: Array<{ date: string; business_id: string; gross_paise: number; refunds_paise: number; net_paise: number }>; registry: Business[] }) {
  const t = p.totals;
  const knownCosts = p.businesses.every((b) => b.cost_completeness === "complete") && p.shared_costs.status !== "not_entered";
  const afterCosts = p.businesses.reduce((s, b) => s + b.net_after_known_costs_paise, 0) - (p.shared_costs.paise ?? 0);
  const tiles: Array<[string, ReactNode, string?]> = [
    ["Revenue", inr(t.gross_paise), "Captured payments"],
    ["Refunds", inr(t.refunds_paise), `${count(t.refund_count)} refund${t.refund_count === 1 ? "" : "s"}`],
    ["Net revenue", inr(t.net_paise)],
    ["Paid orders", count(t.paid_orders), "Products and credit packs"],
    ["Add-on revenue", inr(t.addon_paise)],
    ["Subscriptions", inr(t.subscription_paise), "Recurring plan payments"],
    ["After tracked costs", inr(afterCosts), knownCosts ? "All costs entered" : "Some costs not tracked or entered"],
  ];
  const days = useMemo(() => {
    const m = new Map<string, { gross: number; net: number }>();
    for (const r of daily) { const x = m.get(r.date) ?? { gross: 0, net: 0 }; x.gross += r.gross_paise; x.net += r.net_paise; m.set(r.date, x); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [daily]);
  const maxDay = Math.max(1, ...days.map(([, v]) => v.gross));
  const nameOf = (id: string) => registry.find((b) => b.id === id)?.name ?? id;
  return (
    <>
      <section className="tiles revenue-strip" aria-label="Totals">
        {tiles.map(([l, v, s]) => <div className="tile" key={l}><span className="muted small">{l}</span><span className="hero">{v}</span>{s && <span className="muted small">{s}</span>}</div>)}
      </section>
      <Card icon="building" title="By business" sub="One-time sales, add-ons, credit packs and subscriptions are kept apart. Unavailable costs say so instead of showing ₹0.">
        <div className="table-scroll"><table>
          <thead><tr><th>Business</th><th className="num">Revenue</th><th className="num">Refunds</th><th className="num">Net</th><th>Mix</th>
            <th>Payment fees</th><th>Discounts</th><th>Ad spend</th><th>AI usage</th><th>Other</th><th className="num">After tracked costs</th></tr></thead>
          <tbody>{p.businesses.map((b) => (
            <tr key={b.id}>
              <td><b>{b.name}</b><div className="muted small">{b.kind.replace("_", " ")}</div></td>
              <td className="num">{inr(b.revenue.gross_paise)}</td>
              <td className="num">{inr(b.revenue.refunds_paise)}{b.revenue.refund_dates === "estimated" && <span className="badge warn" title="Some refunds have no refund record; dated by the payment's last update">date est.</span>}</td>
              <td className="num"><b>{inr(b.revenue.net_paise)}</b></td>
              <td className="small">
                {b.revenue.one_time_paise > 0 && <div>Products {inr(b.revenue.one_time_paise)} · {count(b.orders.paid)} orders</div>}
                {b.revenue.addon_paise > 0 && <div>Add-ons {inr(b.revenue.addon_paise)} · {b.orders.addon_attach_rate != null ? `${Math.round(b.orders.addon_attach_rate * 100)}% attach` : ""}</div>}
                {b.revenue.credits_paise > 0 && <div>Credit packs {inr(b.revenue.credits_paise)}</div>}
                {b.revenue.subscription_paise > 0 && <div>Subscriptions {inr(b.revenue.subscription_paise)} · {count(b.orders.subscription_payments)} payments</div>}
                {!b.revenue.gross_paise && <span className="muted">No sales</span>}
              </td>
              <td><Amount m={b.payment_fees} /></td><td><Amount m={b.discounts} /></td><td><Amount m={b.advertising} /></td>
              <td><Amount m={b.ai_usage} /></td><td><Amount m={b.other_costs} /></td>
              <td className="num">{inr(b.net_after_known_costs_paise)}{b.cost_completeness === "partial" && <> <span className="badge warn">partial</span></>}</td>
            </tr>))}
            {p.shared_costs.status !== "not_entered" && <tr><td><b>Shared costs</b><div className="muted small">not tied to one business</div></td><td colSpan={9} /><td className="num">−{inr(p.shared_costs.paise)}</td></tr>}
          </tbody>
        </table></div>
        {(p.duplicates_suppressed > 0 || p.notes.length > 0) && (
          <ul className="muted small notes">
            {p.duplicates_suppressed > 0 && <li>{count(p.duplicates_suppressed)} payment(s) appear in two systems and are counted once.</li>}
            {p.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        )}
      </Card>
      {!productScoped && p.subscriptions && (
        <Card icon="repeat" title="Subscriptions" sub="Recurring CreatorFlowAI plans, separate from one-time product sales">
          <div className="tiles">
            <div className="tile"><span className="muted small">Active paid plans</span><span className="hero">{count(p.subscriptions.active_by_plan.reduce((n, x) => n + Number(x.count), 0))}</span>
              <span className="muted small">{p.subscriptions.active_by_plan.map((x) => `${x.plan} ${x.count}`).join(" · ") || "none"}</span></div>
            <div className="tile"><span className="muted small">New in period</span><span className="hero">{count(p.subscriptions.new_in_period)}</span></div>
            <div className="tile"><span className="muted small">Plan payments in period</span><span className="hero">{inr(p.subscriptions.revenue_in_period_paise)}</span></div>
            <div className="tile"><span className="muted small">Payment issues</span><span className={`hero ${p.subscriptions.payment_issues ? "tone-bad" : ""}`}>{count(p.subscriptions.payment_issues)}</span></div>
            <div className="tile"><span className="muted small">MRR</span><span className="hero"><span className="badge">not tracked</span></span><span className="muted small">{p.subscriptions.mrr.note ?? "Plan prices aren't stored with subscriptions yet"}</span></div>
          </div>
        </Card>
      )}
      <Card icon="bars" title="By day" sub="Revenue per IST calendar day">
        {productScoped ? <p className="muted">Daily product totals are not available. Use Transactions for product-level records.</p> : days.length ? (
          <div className="daybars" role="list">
            {days.map(([d, v]) => (
              <div key={d} className="daybar" role="listitem" title={`${d}: ${inr(v.gross)} revenue, ${inr(v.net)} net`}>
                <span className="bar" style={{ height: `${Math.max(2, (v.gross / maxDay) * 100)}%` }} />
                <span className="muted small">{d.slice(8)}</span>
              </div>
            ))}
          </div>
        ) : <p className="muted">No revenue in this period.</p>}
        {!productScoped && <details className="small"><summary className="muted">Table</summary>
          <table className="compact"><thead><tr><th>Date</th><th>Business</th><th className="num">Revenue</th><th className="num">Refunds</th><th className="num">Net</th></tr></thead>
            <tbody>{daily.map((r) => <tr key={`${r.date}-${r.business_id}`}><td>{r.date}</td><td>{nameOf(r.business_id)}</td><td className="num">{inr(r.gross_paise)}</td><td className="num">{inr(r.refunds_paise)}</td><td className="num">{inr(r.net_paise)}</td></tr>)}</tbody>
          </table>
        </details>}
      </Card>
    </>
  );
}

// ---------- ledger (server-side keyset pagination) ----------
function Ledger({ from, to, env, business, product, registry }: { from: string; to: string; env: string; business: string | null; product: string | null; registry: Business[] }) {
  const [kind, setKind] = useState<"" | "sale" | "refund" | "fee">("");
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [cursor, setCursor] = useState<{ at: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (after: { at: string; key: string } | null) => {
    setBusy(true);
    const { data, error } = await supabase.rpc("hq_ledger_page", {
      p_from: from, p_to: to, p_env: env, p_business: business, p_product: product, p_kind: kind || null,
      p_limit: 100, p_cursor_at: after?.at ?? null, p_cursor_key: after?.key ?? null,
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setError(null);
    const page = data as { rows: LedgerRow[]; next_cursor: { at: string; key: string } | null };
    setRows((r) => (after ? [...r, ...page.rows] : page.rows));
    setCursor(page.next_cursor);
  }, [from, to, env, business, product, kind]);
  useEffect(() => { void fetchPage(null); }, [fetchPage]);

  const nameOf = (id: string) => registry.find((b) => b.id === id)?.name ?? id;
  const exportCsv = () => {
    const cell = (v: unknown) => { const s = v == null ? "" : String(v); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const lines = [["date_ist", "time", "business", "kind", "type", "product", "order", "amount_inr", "source"],
      ...rows.map((r) => [r.ist_date, r.occurred_at, nameOf(r.business_id), r.kind, r.revenue_type, r.product_name, r.order_ref, r.amount_paise / 100, r.source_id])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.map((l) => l.map(cell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `prodx-ledger-${from}-${to}.csv`; a.click();
  };
  return (
    <Card icon="receipt" title="Transactions" sub="Every sale, refund and payment fee behind the totals, de-duplicated, newest first" right={
      <div className="controls">
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Kind">
          <option value="">Sales, refunds and fees</option><option value="sale">Sales</option><option value="refund">Refunds</option><option value="fee">Payment fees</option>
        </select>
        <button onClick={exportCsv} disabled={!rows.length}><Icon name="download" size={15} />Export loaded rows</button>
      </div>}>
      {error && <div className="alert">{error}</div>}
      {rows.length ? (
        <div className="table-scroll"><table>
          <thead><tr><th>When (IST)</th><th>Business</th><th>Kind</th><th>Product</th><th>Order</th><th className="num">Amount</th><th>Source</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.row_key}>
              <td>{new Date(r.occurred_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                {r.date_estimated && <span className="badge warn" title="No refund record; dated by the payment's last update">est.</span>}</td>
              <td>{nameOf(r.business_id)}</td>
              <td><span className={`badge ${r.kind === "refund" ? "warn" : ""}`}>{r.kind}</span>{r.revenue_type && r.kind === "sale" && <span className="muted small"> {r.revenue_type.replace("_", "-")}</span>}</td>
              <td>{r.product_name ?? "—"}</td><td className="small">{r.order_ref ?? "—"}</td>
              <td className={`num ${r.kind !== "sale" ? "tone-bad" : ""}`}>{r.kind === "sale" ? "" : "−"}{inr(r.amount_paise)}</td>
              <td className="muted small">{r.source_id.replace("_", " ")}</td>
            </tr>))}</tbody>
        </table></div>
      ) : !busy && <p className="muted">No transactions in this period.</p>}
      <div className="actions">
        <span className="muted small">{count(rows.length)} loaded</span>
        {cursor && <button onClick={() => void fetchPage(cursor)} disabled={busy}>{busy ? "Loading…" : "Load 100 more"}</button>}
      </div>
    </Card>
  );
}

// ---------- costs ----------
const CATEGORIES = [["advertising", "Ad spend"], ["software", "Software / tools"], ["payment_fees", "Payment fees (not in Razorpay data)"], ["ai_usage", "AI usage (actual bill)"], ["other", "Other"]] as const;

function Costs({ from, to, registry, say, onChange }: { from: string; to: string; registry: Business[]; say: (m: string) => void; onChange: () => Promise<void> }) {
  const [rows, setRows] = useState<Cost[]>([]);
  const [f, setF] = useState({ cost_date: istToday(-1), business_id: "prodx-digital", category: "advertising", amount: "", vendor: "Meta", note: "" });
  const load = useCallback(async () => {
    const { data } = await supabase.from("hq_costs").select("*").gte("cost_date", from).lte("cost_date", to).order("cost_date", { ascending: false }).limit(1000);
    setRows((data ?? []) as Cost[]);
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);
  const nameOf = (id: string | null) => (id ? registry.find((b) => b.id === id)?.name ?? id : "Shared");
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(f.amount) * 100);
    if (!Number.isFinite(amount) || amount < 0) return say("Enter an amount in rupees");
    const { error } = await supabase.from("hq_costs").insert({
      cost_date: f.cost_date, business_id: f.business_id || null, category: f.category, amount_paise: amount, vendor: f.vendor || null, note: f.note || null,
    });
    if (error) return say(error.message);
    setF((s) => ({ ...s, amount: "", note: "" })); say("Cost added"); await load(); await onChange();
  };
  const remove = async (c: Cost) => {
    if (!(await confirmDialog({ title: "Delete this cost?", body: `${inr(c.amount_paise)} ${c.category} on ${c.cost_date}`, confirmLabel: "Delete", tone: "danger" }))) return;
    const { error } = await supabase.from("hq_costs").delete().eq("id", c.id);
    if (error) return say(error.message);
    say("Deleted"); await load(); await onChange();
  };
  return (
    <>
      <Card icon="add" title="Add a cost" sub="Ad spend and other costs aren't in the payment data. Enter ₹0 to confirm there was no spend — a day with nothing entered shows as “not entered”.">
        <form className="controls" onSubmit={add}>
          <input type="date" value={f.cost_date} onChange={(e) => setF({ ...f, cost_date: e.target.value })} aria-label="Date" required />
          <select value={f.business_id} onChange={(e) => setF({ ...f, business_id: e.target.value })} aria-label="Business">
            {registry.filter((b) => b.status !== "archived").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="">Shared (all businesses)</option>
          </select>
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Category">
            {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input inputMode="decimal" placeholder="Amount ₹" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount in rupees" required style={{ width: 110 }} />
          <input placeholder="Vendor" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} aria-label="Vendor" style={{ width: 120 }} />
          <input placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Note" />
          <button className="primary" type="submit"><Icon name="add" size={15} />Add</button>
        </form>
      </Card>
      <Card icon="receipt" title="Costs in this period" sub={`${count(rows.length)} entries · ${inr(rows.reduce((s, c) => s + c.amount_paise, 0))}`}>
        {rows.length ? (
          <div className="table-scroll"><table>
            <thead><tr><th>Date</th><th>Business</th><th>Category</th><th>Vendor</th><th>Note</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id}><td>{c.cost_date}</td><td>{nameOf(c.business_id)}</td><td>{CATEGORIES.find(([k]) => k === c.category)?.[1] ?? c.category}</td>
                <td>{c.vendor ?? "—"}</td><td className="muted small">{c.note}</td><td className="num">{inr(c.amount_paise)}</td>
                <td>{c.source === "manual" && <button className="ghost" onClick={() => void remove(c)} aria-label="Delete cost"><Icon name="trash" size={15} /></button>}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted">Nothing entered for this period.</p>}
      </Card>
    </>
  );
}

// ---------- business registry ----------
function Businesses({ registry, products, say, reload }: { registry: Business[]; products: ProductRef[]; say: (m: string) => void; reload: () => Promise<void> }) {
  const [f, setF] = useState({ id: "", name: "", kind: "digital_products" });
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    void supabase.from("hq_product_business").select("product_id,business_id").then(({ data }) =>
      setMap(Object.fromEntries(((data ?? []) as Array<{ product_id: string; business_id: string }>).map((r) => [r.product_id, r.business_id]))));
  }, [registry]);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const id = f.id.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
    if (!id || !f.name.trim()) return say("Give the business a short id and a name");
    const { error } = await supabase.from("hq_businesses").insert({ id, name: f.name.trim(), kind: f.kind, sort_order: (registry.length + 1) * 10 });
    if (error) return say(error.message);
    setF({ id: "", name: "", kind: "digital_products" }); say("Business added"); await reload();
  };
  const setStatus = async (b: Business, status: string) => {
    const { error } = await supabase.from("hq_businesses").update({ status }).eq("id", b.id);
    if (error) return say(error.message);
    say("Saved"); await reload();
  };
  const assign = async (productId: string, businessId: string) => {
    const { error } = businessId === "prodx-digital"
      ? await supabase.from("hq_product_business").delete().eq("product_id", productId)
      : await supabase.from("hq_product_business").upsert({ product_id: productId, business_id: businessId });
    if (error) return say(error.message);
    setMap((m) => ({ ...m, [productId]: businessId })); say("Product moved"); await reload();
  };
  return (
    <>
      <Card icon="building" title="Businesses" sub="Every business HQ reports on. New ones appear in filters, the overview and the daily Telegram report straight away.">
        <div className="table-scroll"><table>
          <thead><tr><th>Business</th><th>Id</th><th>Kind</th><th>Status</th></tr></thead>
          <tbody>{registry.map((b) => (
            <tr key={b.id}><td><b>{b.name}</b></td><td className="muted small">{b.id}</td><td>{b.kind.replace("_", " ")}</td>
              <td><select value={b.status} onChange={(e) => void setStatus(b, e.target.value)} aria-label={`Status of ${b.name}`}>
                {["active", "paused", "archived"].map((s) => <option key={s} value={s}>{s}</option>)}</select></td></tr>
          ))}</tbody>
        </table></div>
        <form className="controls" onSubmit={add} style={{ marginTop: 12 }}>
          <input placeholder="id e.g. kids-learning" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} aria-label="Business id" />
          <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Business name" />
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Kind">
            <option value="digital_products">Digital products</option><option value="saas">SaaS</option><option value="external">External store (Gumroad, SuperProfile…)</option><option value="other">Other</option>
          </select>
          <button className="primary" type="submit"><Icon name="add" size={15} />Add business</button>
        </form>
        <p className="muted small">External sales (Gumroad, SuperProfile, other gateways) can be loaded into <code>hq_external_transactions</code> by a future integration; they are de-duplicated against Razorpay by payment id.</p>
      </Card>
      <Card icon="product" title="Store products by business" sub="Products sold through pay.prodxstore.com count for ProdX Digital unless moved here">
        <div className="table-scroll"><table>
          <thead><tr><th>Product</th><th>Business</th></tr></thead>
          <tbody>{products.map((p) => (
            <tr key={p.id}><td>{p.name}</td><td>
              <select value={map[p.id] ?? "prodx-digital"} onChange={(e) => void assign(p.id, e.target.value)} aria-label={`Business for ${p.name}`}>
                {registry.filter((b) => b.status !== "archived").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></td></tr>
          ))}</tbody>
        </table></div>
      </Card>
    </>
  );
}

