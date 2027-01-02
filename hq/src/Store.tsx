// ProdXStore store management inside HQ: sales (Razorpay checkout at pay.prodxstore.com),
// the product catalogue shown on prodxstore.com, reviews, contact messages, newsletter and offer banner.
// All reads/writes use the admin's own session; RLS on the pxs_* tables lets only admins through.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { supabase } from "./supabase";
import { confirmDialog } from "./confirm";
import { ago, count, rupees } from "./format";
import { onWebsite, type SalesFilter } from "./product-scope";
import { Icon, type IconName } from "./icons";
import { listingAction, releaseMode, RELEASE_MODES } from "./release-lifecycle.mjs";

export const CHECKOUT_BASE = "https://pay.prodxstore.com";
export const STORE_BASE = "https://prodxstore.com";

// ---------- types ----------
export type Tx = {
  id: string; invoice_no: string | null; order_id: string | null; product_id?: string | null; product_name: string | null; kind: string;
  customer_name: string | null; email: string | null; phone: string | null; amount_paise: number; gateway: string;
  razorpay_order_id: string | null; razorpay_payment_id: string | null; method: string | null; status: string;
  fee_paise: number | null; paid_at: string | null; created_at: string; payment_env?: string | null;
};
type Order = {
  id: string; order_no: string; product_id?: string | null; product_name: string; customer_name: string | null; email: string | null; phone: string | null;
  payment_plan: string; total_paise: number; paid_paise: number; status: string; created_at: string;
  payment_env?: string | null; email_status?: string | null; email_error?: string | null;
};
type Item = {
  id: string; order_id: string; product_id: string | null; kind: "main" | "bump"; product_name: string; price_paise: number;
  status: "active" | "refunded"; fulfillment_status?: "pending" | "delivered" | "failed" | null; fulfillment_error?: string | null;
};
type Refund = { id: string; order_id: string | null; item_id: string | null; amount_paise: number; outcome: "full" | "item" | "review"; created_at: string; payment_env?: string | null };
type Download = { order_id: string; product_id: string | null; download_count: number | null; max_downloads: number | null; expires_at: string | null; last_downloaded_at: string | null };
type Product = {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; price_paise: number;
  mrp_paise: number | null; deposit_paise: number | null; currency: string; gst_note: string | null; offer_badge: string | null;
  offer_ends_at: string | null; features: string[]; thank_you_url: string | null; is_active: boolean; category: string;
  image: string | null; gallery: string[]; badge: string | null; featured: boolean; display_order: number; show_in_store: boolean;
  coming_soon: boolean; cta_text?: string | null; sales_enabled?: boolean; updated_at?: string | null; landing_url: string | null; external_checkout_url: string | null; billing_period: string;
};
type Review = {
  id: string; product_id: string; customer_name: string; customer_email: string | null; rating: number; body: string;
  status: string; is_featured: boolean; created_at: string;
};
type Message = { id: string; name: string; email: string; topic: string; message: string; resolved: boolean; created_at: string };
type Sub = { id: string; email: string; created_at: string };
type Offer = { enabled: boolean; label: string; text: string; link_url: string; link_label: string; countdown_minutes: number };

type Data = {
  tx: Tx[]; orders: Order[]; items: Item[]; refunds: Refund[]; downloads: Download[];
  products: Product[]; reviews: Review[]; messages: Message[]; subs: Sub[]; offer: Offer;
};
const EMPTY_OFFER: Offer = { enabled: false, label: "", text: "", link_url: "", link_label: "", countdown_minutes: 60 };

export type StoreTab = "sales" | "orders" | "delivery" | "customers" | "products" | "reviews" | "messages" | "subscribers" | "offer";
const MONEY_TABS: StoreTab[] = ["sales", "orders", "delivery", "customers"];

// ---------- helpers ----------
const paise = (p: number | null | undefined, cur = "INR") =>
  new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", { style: "currency", currency: cur, maximumFractionDigits: 2 }).format((p ?? 0) / 100);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const KIND: Record<string, string> = { deposit: "Deposit", balance: "Balance", imported: "Imported" };
const ref = (id: string) => `PX-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}
function download(name: string, rows: unknown[][]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
  a.download = name;
  a.click();
}
async function copy(text: string, done: (m: string) => void) {
  try { await navigator.clipboard.writeText(text); done("Copied"); } catch { done(text); }
}

/** Read a whole table in pages of 1,000 (PostgREST's cap), newest first — no silent 2,000-row cut-off. */
async function allRows<T>(table: string, order = "created_at", max = 50_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await supabase.from(table).select("*").order(order, { ascending: false }).order("id").range(from, from + 999);
    if (error) {
      // Tables added by later store releases may be missing on an older database: show the rest.
      if (error.code === "42P01" || /does not exist/i.test(error.message)) return out;
      throw new Error(error.message);
    }
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function loadData(): Promise<Data> {
  const [txRows, orderRows, items, refunds, downloads] = await Promise.all([
    allRows<Tx>("pxs_transactions"), allRows<Order>("pxs_orders"), allRows<Item>("pxs_order_items"),
    allRows<Refund>("pxs_refunds"), allRows<Download>("pxs_downloads"),
  ]);
  const tx = { data: txRows, error: null }, orders = { data: orderRows, error: null };
  const [products, reviews, messages, subs, offer] = await Promise.all([
    supabase.from("pxs_products").select("*").order("display_order").order("created_at"),
    supabase.rpc("pxs_admin_reviews"),
    supabase.from("pxs_messages").select("*").order("created_at", { ascending: false }).limit(500),
    supabase.from("pxs_subscribers").select("*").order("created_at", { ascending: false }).limit(5000),
    supabase.from("pxs_settings").select("value").eq("key", "offer_banner").maybeSingle(),
  ]);
  const err = tx.error || orders.error || products.error || reviews.error || messages.error || subs.error;
  if (err) throw new Error(err.message);
  return {
    tx: tx.data, orders: orders.data, items, refunds, downloads, products: (products.data ?? []) as Product[],
    reviews: (reviews.data ?? []) as Review[], messages: (messages.data ?? []) as Message[], subs: (subs.data ?? []) as Sub[],
    offer: { ...EMPTY_OFFER, ...((offer.data?.value as Partial<Offer>) ?? {}) },
  };
}

// ---------- shell ----------
const isTest = (x: { payment_env?: string | null }) => x.payment_env === "test";

export function Store({ tab, days, refreshed, filter, onCatalogChange }: { tab: StoreTab; days: number; refreshed?: string; filter: SalesFilter; onCatalogChange?: () => void }) {
  const [env, setEnv] = useState<"live" | "test">("live");
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try { setD(await loadData()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  // `refreshed` changes whenever HQ reloads its numbers (button, 5-minute timer, tab focus): reload the store with it.
  // The first value arrives while the page is opening and is skipped, so the store isn't fetched twice.
  const lastRefresh = useRef(refreshed);
  useEffect(() => {
    if (lastRefresh.current && refreshed !== lastRefresh.current) void reload();
    lastRefresh.current = refreshed;
  }, [refreshed, reload]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2200); return () => clearTimeout(t); }, [toast]);

  if (error) return <div className="alert">Couldn't load the store: {error}</div>;
  if (!d) return <div className="center muted">Loading store…</div>;

  const only = filter.kind === "product";
  if (filter.kind === "unavailable" || filter.kind === "business") return <p className="alert">No store checkout scope for this selection.</p>;
  const sold = (id: string | null | undefined) => !only || id === filter.id;
  const orders = d.orders.filter(o=>isTest(o)===(env==="test") && sold(o.product_id));
  const orderIds = new Set(orders.map(o=>o.id));
  const tx = d.tx.filter(t=>isTest(t)===(env==="test") && (!only || t.product_id===filter.id || (t.product_id==null && t.order_id!=null && orderIds.has(t.order_id))));
  // Live and test payments are never mixed: every page sees one or the other. The product selector narrows both.
  const view: Data = {
    ...d,
    tx, orders,
    items: d.items.filter(i=>orderIds.has(i.order_id)),
    downloads: d.downloads.filter(i=>orderIds.has(i.order_id)),
    refunds: d.refunds.filter(r=>isTest(r)===(env==="test") && (!only || (r.order_id!=null && orderIds.has(r.order_id)))),
    products: only ? d.products.filter((p) => p.id === filter.id) : d.products,
  };
  const ctx = { d: view, reload, say: setToast, onCatalogChange };

  return (
    <main className="grid">
      {MONEY_TABS.includes(tab) && <div className="page-tools">
        <div className="seg" role="group" aria-label="Payments">
          <button className={env === "live" ? "on" : ""} aria-pressed={env === "live"} onClick={() => setEnv("live")}>Live</button>
          <button className={env === "test" ? "on" : ""} aria-pressed={env === "test"} onClick={() => setEnv("test")}>
            Test{d.tx.some(isTest) ? ` (${d.tx.filter(isTest).length})` : ""}
          </button>
        </div>
        <a className="btn" href={STORE_BASE} target="_blank" rel="noreferrer">Open store<Icon name="external" size={14} /></a>
      </div>}
      {env === "test" && MONEY_TABS.includes(tab) && <div className="alert info">Test mode: these are sandbox payments. They are excluded from every revenue figure and report.</div>}
      {only && MONEY_TABS.includes(tab) && <p className="muted small">Main-product orders and UUID-linked transactions only. Order totals can include add-ons; use Revenue for item-level allocation. Unmapped historical payments are excluded.</p>}
      {tab === "sales" && env === "live" && <StoreTiles d={view} days={days} />}
      {tab === "sales" && <Sales {...ctx} />}
      {tab === "orders" && <Orders {...ctx} />}
      {tab === "delivery" && <Delivery {...ctx} />}
      {tab === "customers" && <Customers {...ctx} />}
      {tab === "products" && <Products {...ctx} />}
      {tab === "reviews" && <Reviews {...ctx} />}
      {tab === "messages" && <Messages {...ctx} />}
      {tab === "subscribers" && <Subscribers {...ctx} />}
      {tab === "offer" && <OfferForm {...ctx} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
type Ctx = { d: Data; reload: () => Promise<void>; say: (m: string) => void; onCatalogChange?: () => void };

function StoreTiles({ d, days }: { d: Data; days: number }) {
  const ok = d.tx.filter((t) => t.status === "success");
  const ist = (s: string) => new Date(s).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const today = ist(new Date().toISOString());
  const cutoff = Date.now() - days * 86_400_000;
  const sum = (a: Tx[]) => a.reduce((s, t) => s + t.amount_paise, 0) / 100;
  const pending = d.orders.filter((o) => o.status === "partially_paid").reduce((s, o) => s + o.total_paise - o.paid_paise, 0) / 100;
  const liveOrders = new Set(d.orders.filter((o) => o.status === "paid" && new Date(o.created_at).getTime() >= cutoff).map((o) => o.id));
  const bumps = d.items.filter((i) => i.kind === "bump" && i.status === "active" && liveOrders.has(i.order_id));
  const tiles = [
    { label: "Store sales today", v: rupees(sum(ok.filter((t) => t.paid_at && ist(t.paid_at) === today))) },
    { label: `Last ${days} days`, v: rupees(sum(ok.filter((t) => t.paid_at && new Date(t.paid_at).getTime() >= cutoff))) },
    { label: "All-time", v: rupees(sum(ok)) },
    { label: "Successful payments", v: count(ok.length) },
    { label: `Add-ons · ${days} days`, v: `${rupees(bumps.reduce((s, i) => s + i.price_paise, 0) / 100)} · ${liveOrders.size ? Math.round((bumps.length / liveOrders.size) * 100) : 0}%` },
    { label: "Balances to collect", v: rupees(pending) },
  ];
  return (
    <section className="tiles">
      {tiles.map((t) => <div className="tile" key={t.label}><span className="muted small">{t.label}</span><span className="hero">{t.v}</span></div>)}
    </section>
  );
}

function Card({ icon, title, sub, right, children }: { icon: IconName; title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header><div><h2><Icon name={icon} size={16} />{title}</h2>{sub && <span className="muted small">{sub}</span>}</div>{right}</header>
      {children}
    </section>
  );
}

function Search({ q, setQ, placeholder = "Search…" }: { q: string; setQ: (v: string) => void; placeholder?: string }) {
  return <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Search" />;
}
const has = (q: string, ...vals: Array<string | null | undefined>) =>
  !q || vals.some((v) => (v ?? "").toLowerCase().includes(q.toLowerCase()));

function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

/** Long lists render 100 rows at a time. */
function usePage<T>(rows: T[], size = 100): { shown: T[]; more: ReactNode } {
  const [n, setN] = useState(size);
  useEffect(() => setN(size), [rows.length, size]);
  return {
    shown: rows.slice(0, n),
    more: rows.length > n ? (
      <div className="actions"><span className="muted small">Showing {n} of {count(rows.length)}</span>
        <button onClick={() => setN((x) => x + size)}>Show {Math.min(size, rows.length - n)} more</button></div>
    ) : null,
  };
}

const mailPill = (s: string | null | undefined) => {
  const v = (s ?? "").toLowerCase();
  if (!v) return <span className="muted small">—</span>;
  const tone = v === "sent" || v === "delivered" ? "" : v === "failed" ? "bad" : "warn";
  return <span className={`badge ${tone}`}>{v === "not_configured" ? "email off" : v}</span>;
};
const fulfilPill = (i: Item) =>
  i.status === "refunded" ? <span className="badge warn">refunded</span>
  : i.fulfillment_status === "delivered" ? <span className="badge">delivered</span>
  : i.fulfillment_status === "failed" ? <span className="badge bad" title={i.fulfillment_error ?? ""}>delivery failed</span>
  : <span className="badge warn">pending</span>;

function ItemLines({ o, items, refunds }: { o: Order; items: Item[]; refunds: Refund[] }) {
  const mine = items.filter((i) => i.order_id === o.id).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "main" ? -1 : 1));
  const rs = refunds.filter((r) => r.order_id === o.id);
  return (
    <>
      {mine.length > 1 ? mine.map((i) => (
        <div key={i.id} className="small">
          {i.kind === "bump" && <span className="badge">add-on</span>} {i.product_name} · {paise(i.price_paise)} {fulfilPill(i)}
        </div>
      )) : <>{o.product_name}{mine[0] && <> {fulfilPill(mine[0])}</>}</>}
      {rs.map((r) => {
        const it = mine.find((i) => i.id === r.item_id);
        const label = r.outcome === "full" ? "Full refund" : r.outcome === "item" ? `Refunded: ${it?.product_name ?? "add-on"}` : "Refund to review";
        return <div key={r.id} className={`small ${r.outcome === "review" ? "tone-bad" : "muted"}`}>{label} · {paise(r.amount_paise)} · {when(r.created_at)}</div>;
      })}
    </>
  );
}

const pill = (status: string) => {
  const tone = ["success", "paid"].includes(status) ? "" : ["failed", "cancelled"].includes(status) ? "bad" : "warn";
  const label = status === "created" ? "pending" : status.replace("_", " ");
  return <span className={`badge ${tone}`}>{label}</span>;
};

// ---------- Sales ----------
function Sales({ d }: Ctx) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<Tx | null>(null);
  const rows = d.tx.filter((t) => (status === "all" || t.status === status) &&
    has(q, t.invoice_no, t.customer_name, t.email, t.phone, t.product_name, t.razorpay_payment_id));
  const page = usePage(rows);
  const exportCsv = () => download(`prodxstore-sales-${new Date().toISOString().slice(0, 10)}.csv`, [
    ["invoice", "customer", "email", "phone", "product", "type", "method", "amount_inr", "fee_inr", "status", "razorpay_payment_id", "paid_at"],
    ...rows.map((t) => [t.invoice_no, t.customer_name, t.email, t.phone, t.product_name, t.kind, t.method, t.amount_paise / 100,
      t.fee_paise != null ? t.fee_paise / 100 : "", t.status, t.razorpay_payment_id, t.paid_at]),
  ]);
  return (
    <Card icon="card" title="Payments" sub="Every payment through pay.prodxstore.com, plus other Razorpay payments" right={
      <div className="controls">
        <Search q={q} setQ={setQ} placeholder="Name, email, invoice, product…" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {["all", "success", "created", "failed", "refunded"].map((s) => <option key={s} value={s}>{s === "all" ? "All statuses" : s === "created" ? "pending" : s}</option>)}
        </select>
        <button onClick={exportCsv}><Icon name="download" size={15} />Export CSV</button>
      </div>}>
      {rows.length ? (<>
        <div className="table-scroll"><table>
          <thead><tr><th>Invoice</th><th>Customer</th><th>Product</th><th>Gateway</th><th>Date</th><th className="num">Amount</th><th>Status</th></tr></thead>
          <tbody>{page.shown.map((t) => (
            <tr key={t.id}>
              <td><button className="link" onClick={() => setOpen(t)}>{t.invoice_no ?? "view"}</button></td>
              <td>{t.customer_name ?? "—"}<div className="muted small">{t.email ?? t.phone ?? ""}</div></td>
              <td>{t.product_name}{KIND[t.kind] && <span className="badge warn">{KIND[t.kind]}</span>}</td>
              <td>{t.gateway}<div className="muted small">{t.method ?? ""}</div></td>
              <td>{when(t.paid_at ?? t.created_at)}</td>
              <td className="num">{paise(t.amount_paise)}</td>
              <td>{pill(t.status)}</td>
            </tr>))}
          </tbody></table></div>{page.more}</>
      ) : <p className="muted">No sales yet.</p>}
      {open && <Modal onClose={() => setOpen(null)}>
        <h2>{open.invoice_no ?? "Payment"}</h2>
        <p className="muted small">{open.product_name}{KIND[open.kind] ? ` · ${KIND[open.kind]}` : ""}</p>
        <table className="compact"><tbody>
          {([["Amount", paise(open.amount_paise)], ["Status", open.status], ["Customer", open.customer_name], ["Email", open.email],
            ["Phone", open.phone], ["Method", open.method], ["Razorpay payment", open.razorpay_payment_id], ["Razorpay order", open.razorpay_order_id],
            ["Razorpay fee (incl. GST)", open.fee_paise != null ? paise(open.fee_paise) : null],
            ["Net to you", open.fee_paise != null ? paise(open.amount_paise - open.fee_paise) : null], ["Paid at", when(open.paid_at)]] as Array<[string, string | null]>)
            .filter(([, v]) => v).map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td>{v}</td></tr>)}
        </tbody></table>
        <div className="actions">
          {open.razorpay_payment_id && <a className="btn" target="_blank" rel="noreferrer" href={`https://dashboard.razorpay.com/app/payments/${encodeURIComponent(open.razorpay_payment_id)}`}>Open in Razorpay<Icon name="external" size={14} /></a>}
          <button onClick={() => setOpen(null)}>Close</button>
        </div>
      </Modal>}
    </Card>
  );
}

// ---------- Orders ----------
function Orders({ d, say }: Ctx) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const withAddon = useMemo(() => new Set(d.items.filter((i) => i.kind === "bump").map((i) => i.order_id)), [d.items]);
  const rows = d.orders.filter((o) => (status === "all" || o.status === status || (status === "with_addon" && withAddon.has(o.id)))
    && has(q, o.order_no, o.customer_name, o.email, o.phone, o.product_name));
  const page = usePage(rows);
  return (
    <Card icon="orders" title="Orders" sub="Created when someone starts checkout. Deposit orders show the balance still to collect." right={
      <div className="controls">
        <Search q={q} setQ={setQ} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {["all", "paid", "partially_paid", "pending", "cancelled", "with_addon"].map((s) => <option key={s} value={s}>{s === "all" ? "All statuses" : s === "with_addon" ? "With add-on" : s.replace("_", " ")}</option>)}
        </select>
      </div>}>
      {rows.length ? (<>
        <div className="table-scroll"><table>
          <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Plan</th><th>Date</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th><th>Status</th><th>Email</th><th /></tr></thead>
          <tbody>{page.shown.map((o) => {
            const bal = o.total_paise - o.paid_paise;
            return (
              <tr key={o.id}>
                <td><b>{o.order_no}</b></td>
                <td>{o.customer_name ?? "—"}<div className="muted small">{o.email} {o.phone}</div></td>
                <td><ItemLines o={o} items={d.items} refunds={d.refunds} /></td><td>{o.payment_plan === "deposit" ? "Deposit" : "Full"}</td>
                <td>{when(o.created_at)}</td>
                <td className="num">{paise(o.total_paise)}</td><td className="num">{paise(o.paid_paise)}</td>
                <td className="num">{bal > 0 ? paise(bal) : "—"}</td>
                <td>{pill(o.status)}</td>
                <td>{mailPill(o.email_status)}</td>
                <td>{o.status === "partially_paid" && <button onClick={() => void copy(`${CHECKOUT_BASE}/order/${o.id}`, say)}><Icon name="copy" size={14} />Copy balance link</button>}</td>
              </tr>);
          })}</tbody></table></div>{page.more}</>
      ) : <p className="muted">No orders yet.</p>}
    </Card>
  );
}

// ---------- Delivery tracking ----------
function Delivery({ d }: Ctx) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "problems">("problems");
  const paid = d.orders.filter((o) => o.status === "paid" || o.status === "partially_paid");
  const dl = useMemo(() => {
    const m = new Map<string, Download[]>();
    for (const x of d.downloads) m.set(x.order_id, [...(m.get(x.order_id) ?? []), x]);
    return m;
  }, [d.downloads]);
  const itemsOf = (o: Order) => d.items.filter((i) => i.order_id === o.id);
  const problem = (o: Order) => (o.email_status ?? "").toLowerCase() === "failed" || (o.email_status ?? "").toLowerCase() === "partial"
    || itemsOf(o).some((i) => i.status === "active" && i.fulfillment_status !== "delivered");
  const rows = paid.filter((o) => (only === "all" || problem(o)) && has(q, o.order_no, o.customer_name, o.email, o.product_name));
  const page = usePage(rows);
  const failedEmails = paid.filter((o) => (o.email_status ?? "").toLowerCase() === "failed").length;
  const undelivered = paid.reduce((n, o) => n + itemsOf(o).filter((i) => i.status === "active" && i.fulfillment_status !== "delivered").length, 0);
  const neverOpened = paid.filter((o) => !(dl.get(o.id) ?? []).some((x) => (x.download_count ?? 0) > 0)).length;
  return (
    <>
      <section className="tiles">
        {[["Paid orders", count(paid.length)], ["Delivery emails failed", count(failedEmails)], ["Items not delivered", count(undelivered)], ["Not downloaded yet", count(neverOpened)]]
          .map(([l, v]) => <div className="tile" key={l}><span className="muted small">{l}</span><span className="hero">{v}</span></div>)}
      </section>
      <Card icon="delivery" title="Did every buyer get their product?" sub="Delivery email status, per-item fulfillment (main product and add-on) and download-link use" right={
        <div className="controls">
          <Search q={q} setQ={setQ} />
          <div className="seg" role="group" aria-label="Filter">
            <button className={only === "problems" ? "on" : ""} aria-pressed={only === "problems"} onClick={() => setOnly("problems")}>Needs attention</button>
            <button className={only === "all" ? "on" : ""} aria-pressed={only === "all"} onClick={() => setOnly("all")}>All paid</button>
          </div>
        </div>}>
        {rows.length ? (<>
          <div className="table-scroll"><table>
            <thead><tr><th>Order</th><th>Buyer</th><th>Items</th><th>Email</th><th>Downloads</th><th>Link expires</th></tr></thead>
            <tbody>{page.shown.map((o) => {
              const ds = dl.get(o.id) ?? [];
              const used = ds.reduce((n, x) => n + (x.download_count ?? 0), 0), max = ds.reduce((n, x) => n + (x.max_downloads ?? 0), 0);
              const exp = ds.map((x) => x.expires_at).filter(Boolean).sort().pop() ?? null;
              const last = ds.map((x) => x.last_downloaded_at).filter(Boolean).sort().pop() ?? null;
              return (
                <tr key={o.id}>
                  <td><b>{o.order_no}</b><div className="muted small">{when(o.created_at)}</div></td>
                  <td>{o.customer_name ?? "—"}<div className="muted small">{o.email}</div></td>
                  <td><ItemLines o={o} items={d.items} refunds={d.refunds} /></td>
                  <td>{mailPill(o.email_status)}{o.email_error && <div className="small tone-bad">{o.email_error}</div>}</td>
                  <td>{ds.length ? <>{used} / {max || "∞"}<div className="muted small">{last ? `last ${ago(last)}` : "never opened"}</div></> : <span className="muted small">no link</span>}</td>
                  <td>{exp ? <span className={new Date(exp) < new Date() ? "tone-bad" : ""}>{when(exp)}</span> : "—"}</td>
                </tr>);
            })}</tbody></table></div>{page.more}</>
        ) : <p className="muted">{only === "problems" ? "Nothing needs attention — every paid order was delivered." : "No paid orders yet."}</p>}
      </Card>
    </>
  );
}

// ---------- Customers ----------
function Customers({ d }: Ctx) {
  const [q, setQ] = useState("");
  const all = useMemo(() => {
    const by = new Map<string, { name: string | null; email: string | null; phone: string | null; n: number; v: number; last: string; products: Set<string> }>();
    for (const t of d.tx) {
      if (t.status !== "success") continue;
      const k = (t.email ?? t.phone ?? t.customer_name ?? "").toLowerCase();
      if (!k) continue;
      const c = by.get(k) ?? { name: t.customer_name, email: t.email, phone: t.phone, n: 0, v: 0, last: t.paid_at ?? t.created_at, products: new Set<string>() };
      c.n += 1; c.v += t.amount_paise; if (t.product_name) c.products.add(t.product_name);
      const w = t.paid_at ?? t.created_at; if (w > c.last) c.last = w;
      by.set(k, c);
    }
    return [...by.values()].sort((a, b) => b.v - a.v);
  }, [d.tx]);
  const rows = all.filter((c) => has(q, c.name, c.email, c.phone));
  const page = usePage(rows);
  const exportCsv = () => download(`prodxstore-customers-${new Date().toISOString().slice(0, 10)}.csv`, [
    ["name", "email", "phone", "orders", "spent_inr", "last_purchase", "products"],
    ...rows.map((c) => [c.name, c.email, c.phone, c.n, c.v / 100, c.last, [...c.products].join("; ")]),
  ]);
  return (
    <Card icon="users" title="Customers" sub={`${count(all.length)} paying customers · ${count(all.filter((c) => c.n > 1).length)} bought more than once`} right={
      <div className="controls"><Search q={q} setQ={setQ} placeholder="Name, email or phone" /><button onClick={exportCsv}><Icon name="download" size={15} />Export CSV</button></div>}>
      {rows.length ? (<>
        <div className="table-scroll"><table>
          <thead><tr><th>Customer</th><th>Bought</th><th className="num">Payments</th><th className="num">Spent</th><th>Last</th></tr></thead>
          <tbody>{page.shown.map((c) => (
            <tr key={`${c.email}-${c.phone}-${c.name}`}>
              <td>{c.name ?? "—"}<div className="muted small">{c.email}{c.phone ? ` · ${c.phone}` : ""}</div></td>
              <td className="muted small">{[...c.products].join(", ")}</td>
              <td className="num">{c.n}</td><td className="num"><b>{paise(c.v)}</b></td><td>{when(c.last)}</td>
            </tr>))}</tbody></table></div>{page.more}</>
      ) : <p className="muted">No paying customers yet.</p>}
    </Card>
  );
}

// ---------- Products ----------
function Products({ d, reload, say, onCatalogChange }: Ctx) {
  const [editing, setEditing] = useState<Partial<Product> | null>(null);
  const buyLink = (p: Product) => listingAction(p, CHECKOUT_BASE).url;
  return (
    <Card icon="product" title="Products" sub="Products marked “on website” appear on prodxstore.com straight away. INR products sell through Razorpay checkout; others link to their own page."
      right={<button className="primary-sm" onClick={() => setEditing({ is_active: false, show_in_store: false, currency: "INR", features: [], gallery: [], category: "Creator Tools", billing_period: "one-time", gst_note: "incl. GST", display_order: d.products.length + 1 })}>+ New product</button>}>
      <div className="table-scroll"><table>
        <thead><tr><th /><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">MRP</th><th className="num">Deposit</th><th>On store</th><th>Checkout</th><th /></tr></thead>
        <tbody>{d.products.map((p) => (
          <tr key={p.id}>
            <td>{p.image ? <img className="thumb" src={p.image} alt="" /> : <span className="thumb empty" />}</td>
            <td><b>{p.name}</b>{p.badge && <span className="badge warn">{p.badge}</span>}<div className="muted small">/checkout/{p.slug}</div></td>
            <td>{p.category}</td>
            <td className="num">{p.coming_soon ? "Not for sale" : paise(p.price_paise, p.currency)}</td>
            <td className="num">{p.mrp_paise ? paise(p.mrp_paise, p.currency) : "—"}</td>
            <td className="num">{p.deposit_paise ? paise(p.deposit_paise, p.currency) : "—"}</td>
            <td>{!p.is_active ? <span className="badge bad">switched off</span> : p.show_in_store ? <span className="badge good">on website</span> : <span className="badge warn">not on website</span>}</td>
            <td className="muted small">{p.coming_soon ? RELEASE_MODES[releaseMode(p) as keyof typeof RELEASE_MODES] : p.external_checkout_url ? "Own page" : p.currency === "INR" ? (p.sales_enabled === false ? "Sales disabled" : "Razorpay") : "—"}</td>
            <td className="row-actions">
              {buyLink(p) && <button onClick={() => void copy(buyLink(p)!, say)}><Icon name="copy" size={14} />Copy public action</button>}
              {onWebsite(p) ? <a className="btn" href={`${STORE_BASE}/product/${p.slug}`} target="_blank" rel="noreferrer"><Icon name="view" size={14} />View</a>
                : <button disabled title={p.is_active ? "Not on prodxstore.com. Edit it and tick “Show on prodxstore.com”." : "Switched off. Edit it and tick “Live” and “Show on prodxstore.com”."}><Icon name="view" size={14} />View</button>}
              <button onClick={() => setEditing(p)}><Icon name="edit" size={14} />Edit</button>
            </td>
          </tr>))}
        </tbody></table></div>
      {editing && <ProductEditor p={editing} all={d.products} onClose={() => setEditing(null)}
        onSaved={async (listed) => { setEditing(null); await reload(); onCatalogChange?.(); say(listed ? "Saved. It’s on prodxstore.com." : "Saved. It’s not shown on prodxstore.com."); }} />}
    </Card>
  );
}

function ProductEditor({ p, all, onClose, onSaved }: { p: Partial<Product>; all: Product[]; onClose: () => void; onSaved: (listed: boolean) => Promise<void> }) {
  const managed = !!p.id && !!p.coming_soon && Object.values(RELEASE_MODES).includes(p.cta_text ?? "");
  const r = (v: number | null | undefined) => (v ? String(v / 100) : "");
  const local = (iso: string | null | undefined) => iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
  const [f, setF] = useState({
    name: p.name ?? "", slug: p.slug ?? "", category: p.category ?? "", tagline: p.tagline ?? "", description: p.description ?? "",
    image: p.image ?? "", gallery: (p.gallery ?? []).join("\n"), price: r(p.price_paise), currency: p.currency ?? "INR",
    mrp: r(p.mrp_paise), deposit: r(p.deposit_paise), gst_note: p.gst_note ?? "", billing_period: p.billing_period ?? "one-time",
    badge: p.badge ?? "", display_order: String(p.display_order ?? 0), offer_badge: p.offer_badge ?? "", offer_ends_at: local(p.offer_ends_at),
    features: (p.features ?? []).join("\n"), landing_url: p.landing_url ?? "", external_checkout_url: p.external_checkout_url ?? "",
    thank_you_url: p.thank_you_url ?? "", is_active: p.is_active ?? true, show_in_store: p.show_in_store ?? true,
    featured: p.featured ?? false, coming_soon: p.coming_soon ?? false,
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cats = useMemo(() => [...new Set(["Creator Tools", "AI Software", "AI Prompts", "Marketing", "Kids Learning", ...all.map((x) => x.category)])], [all]);
  const set = (k: keyof typeof f) => (e: { target: { value: string; type?: string; checked?: boolean } }) =>
    setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? !!e.target.checked : e.target.value }));

  const upload = async (file: File) => {
    if (file.size > 8 * 1024 * 1024) return setErr("Image must be under 8 MB");
    setErr("Uploading…");
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from("pxs-product-images").upload(path, file, { contentType: file.type });
    if (error) return setErr(`Upload failed: ${error.message}`);
    setF((s) => ({ ...s, image: supabase.storage.from("pxs-product-images").getPublicUrl(path).data.publicUrl }));
    setErr(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const toPaise = (v: string) => (v.trim() === "" ? null : Math.round(parseFloat(v) * 100));
    const lines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);
    const row = {
      name: f.name.trim(), slug: f.slug.trim().toLowerCase(), category: f.category.trim() || "Creator Tools",
      tagline: f.tagline || null, description: f.description || null, image: f.image || null, gallery: lines(f.gallery),
      price_paise: toPaise(f.price) ?? 0, currency: f.currency, mrp_paise: toPaise(f.mrp), deposit_paise: toPaise(f.deposit),
      gst_note: f.gst_note || null, billing_period: f.billing_period || "one-time", badge: f.badge || null,
      display_order: parseInt(f.display_order || "0", 10), offer_badge: f.offer_badge || null,
      offer_ends_at: f.offer_ends_at ? new Date(f.offer_ends_at).toISOString() : null, features: lines(f.features),
      landing_url: f.landing_url || null, external_checkout_url: f.external_checkout_url || null, thank_you_url: f.thank_you_url || null,
      is_active: f.is_active, show_in_store: f.show_in_store, featured: f.featured, coming_soon: f.coming_soon,
      updated_at: new Date().toISOString(),
    };
    if (!/^[a-z0-9-]+$/.test(row.slug)) return setErr("URL slug: lowercase letters, numbers and dashes only.");
    if (row.currency !== "INR" && !row.external_checkout_url && !row.coming_soon) return setErr("Razorpay checkout sells INR only — add an external checkout URL for USD products.");
    if (!Number.isSafeInteger(row.price_paise) || row.price_paise <= 0) return setErr("Price must be a positive amount (existing catalogue constraint).");
    if (row.deposit_paise && row.deposit_paise >= row.price_paise) return setErr("Deposit must be less than the price.");
    if ((row.is_active !== p.is_active || row.show_in_store !== p.show_in_store) && (row.is_active && row.show_in_store) && !window.confirm("Make this product visible on the public storefront?")) return;
    setBusy(true);
    let result;
    if(p.id){
      let update=supabase.from("pxs_products").update(row).eq("id",p.id);
      update=p.updated_at?update.eq("updated_at",p.updated_at):update.is("updated_at",null);
      result=await update.select("id").maybeSingle();
    } else result=await supabase.from("pxs_products").insert(row).select("id").single();
    const {error,data}=result;
    setBusy(false);
    if(!error&&!data)return setErr("Listing changed. Cancel and refresh before saving.");
    if (error) return setErr(error.code === "23505" ? "That URL slug is already used by another product." : error.message);
    await onSaved(f.is_active && f.show_in_store);
  };

  const T = ({ label, k, ...rest }: { label: string; k: keyof typeof f } & InputHTMLAttributes<HTMLInputElement>) =>
    <label className="field"><span>{label}</span><input value={f[k] as string} onChange={set(k)} {...rest} /></label>;
  const C = ({ label, k }: { label: string; k: keyof typeof f }) =>
    <label className="check"><input type="checkbox" checked={f[k] as boolean} onChange={set(k)} /> {label}</label>;

  return (
    <Modal onClose={onClose}>
      <form onSubmit={save} className="form">
        <h2>{p.id ? "Edit product" : "New product"}</h2>
        <label className="field"><span>Name</span><input required value={f.name} onChange={(e) => {
          const name = e.target.value;
          setF((s) => ({ ...s, name, slug: p.id ? s.slug : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) }));
        }} /></label>
        <div className="row2">
          {T({ label: "URL slug (link: /checkout/slug)", k: "slug", required: true })}
          <label className="field"><span>Category</span><input list="pxs-cats" value={f.category} onChange={set("category")} />
            <datalist id="pxs-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist></label>
        </div>
        {T({ label: "Tagline (one line)", k: "tagline" })}
        <label className="field"><span>Description</span><textarea rows={3} value={f.description} onChange={set("description")} /></label>
        <label className="field"><span>Cover image</span>
          <div className="img-row">
            {f.image ? <img className="thumb lg" src={f.image} alt="" /> : <span className="thumb lg empty" />}
            <input value={f.image} onChange={set("image")} placeholder="Paste an image URL or upload" />
            <label className="btn">Upload<input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /></label>
          </div></label>
        <label className="field"><span>Gallery images (one URL per line)</span><textarea rows={2} value={f.gallery} onChange={set("gallery")} /></label>
        <div className="row2">
          {T({ label: managed ? "Internal price placeholder (not displayed or charged)" : "Price", k: "price", type: "number", step: "0.01", min: "0.01", required: true })}
          <label className="field"><span>Currency</span><select value={f.currency} onChange={set("currency")}><option>INR</option><option>USD</option></select></label>
        </div>
        <div className="row2">
          {T({ label: "MRP (shown struck out)", k: "mrp", type: "number", step: "0.01" })}
          {T({ label: "Deposit (blank = no part payment)", k: "deposit", type: "number", step: "0.01" })}
        </div>
        <div className="row2">
          {T({ label: "Price note", k: "gst_note", placeholder: "incl. GST" })}
          {T({ label: "Billing", k: "billing_period", placeholder: "one-time / per month" })}
        </div>
        <div className="row2">
          {T({ label: "Card badge", k: "badge", placeholder: "Best Seller / Trending" })}
          {T({ label: "Sort order (smaller = first)", k: "display_order", type: "number" })}
        </div>
        <div className="row2">
          {T({ label: "Checkout offer badge", k: "offer_badge", placeholder: "Black Friday offer is live now" })}
          {T({ label: "Offer ends (countdown)", k: "offer_ends_at", type: "datetime-local" })}
        </div>
        <label className="field"><span>Features (one per line)</span><textarea rows={4} value={f.features} onChange={set("features")} /></label>
        {T({ label: "Landing page URL (optional)", k: "landing_url" })}
        {T({ label: "External checkout URL (blank = sell with Razorpay here)", k: "external_checkout_url", disabled: managed })}
        {T({ label: "After-payment redirect URL (download / thank-you page)", k: "thank_you_url" })}
        <div className="checks">{C({ label: "Live", k: "is_active" })}{C({ label: "Show on prodxstore.com", k: "show_in_store" })}{C({ label: "Featured", k: "featured" })}{managed ? <span className="muted small">Release action managed in Product Center; store checkout remains locked.</span> : C({ label: "Coming soon", k: "coming_soon" })}</div>
        {err && <p className={err === "Uploading…" ? "muted small" : "tone-bad small"}>{err}</p>}
        <div className="actions"><button type="button" onClick={onClose}>Cancel</button><button className="primary-sm" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
      </form>
    </Modal>
  );
}

// ---------- Reviews ----------
function Reviews({ d, reload, say }: Ctx) {
  const [status, setStatus] = useState("all");
  const name = (id: string) => d.products.find((p) => p.id === id)?.name ?? "—";
  const rows = d.reviews.filter((r) => status === "all" || r.status === status);
  const patch = async (id: string, body: Partial<Review>) => {
    const { error } = await supabase.from("pxs_reviews").update(body).eq("id", id);
    if (error) return say(error.message);
    await reload(); say("Review updated");
  };
  return (
    <Card icon="star" title="Reviews" sub="Customers leave these on product pages. Approve to publish; tick Home page to feature it."
      right={<select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
        {["all", "pending", "approved", "rejected", "hidden"].map((s) => <option key={s} value={s}>{s === "all" ? "All" : s}</option>)}</select>}>
      {rows.length ? (
        <div className="table-scroll"><table>
          <thead><tr><th>Customer</th><th>Product</th><th>Rating</th><th>Review</th><th>Date</th><th>Status</th><th>Home page</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{r.customer_name}<div className="muted small">{r.customer_email}</div></td>
              <td>{name(r.product_id)}</td>
              <td className="stars">{"★".repeat(r.rating)}<span className="muted">{"★".repeat(5 - r.rating)}</span></td>
              <td className="wrap">{r.body}</td><td>{ago(r.created_at)}</td>
              <td><select value={r.status} onChange={(e) => void patch(r.id, { status: e.target.value })} aria-label="Review status">
                {["pending", "approved", "rejected", "hidden"].map((s) => <option key={s}>{s}</option>)}</select></td>
              <td><input type="checkbox" checked={r.is_featured} onChange={(e) => void patch(r.id, { is_featured: e.target.checked })} aria-label="Feature on home page" /></td>
            </tr>))}
          </tbody></table></div>
      ) : <p className="muted">No reviews here.</p>}
    </Card>
  );
}

// ---------- Messages ----------
function Messages({ d, reload, say }: Ctx) {
  const [show, setShow] = useState<"open" | "all">("open");
  const rows = d.messages.filter((m) => show === "all" || !m.resolved);
  const toggle = async (m: Message) => {
    const { error } = await supabase.from("pxs_messages").update({ resolved: !m.resolved }).eq("id", m.id);
    if (error) return say(error.message);
    await reload();
  };
  return (
    <Card icon="message" title="Contact messages" sub="From the contact form on prodxstore.com. Reply from your email."
      right={<div className="seg">{(["open", "all"] as const).map((s) => <button key={s} className={show === s ? "on" : ""} onClick={() => setShow(s)}>{s === "open" ? "Open" : "All"}</button>)}</div>}>
      {rows.length ? (
        <div className="table-scroll"><table>
          <thead><tr><th>Ref</th><th>From</th><th>Topic</th><th>Message</th><th>Received</th><th /></tr></thead>
          <tbody>{rows.map((m) => (
            <tr key={m.id} className={m.resolved ? "dim" : ""}>
              <td>{ref(m.id)}</td>
              <td>{m.name}<div className="small"><a href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.topic} (${ref(m.id)})`)}`}>{m.email}</a></div></td>
              <td>{m.topic}</td><td className="wrap">{m.message}</td><td>{ago(m.created_at)}</td>
              <td><button onClick={() => void toggle(m)}>{m.resolved ? "Reopen" : "Mark resolved"}</button></td>
            </tr>))}
          </tbody></table></div>
      ) : <p className="muted">{show === "open" ? "No open messages." : "No messages yet."}</p>}
    </Card>
  );
}

// ---------- Subscribers ----------
function Subscribers({ d, reload, say }: Ctx) {
  const [q, setQ] = useState("");
  const rows = d.subs.filter((s) => has(q, s.email));
  const remove = async (s: Sub) => {
    if (!(await confirmDialog({ title: "Remove from the newsletter?", body: s.email, confirmLabel: "Remove", tone: "danger" }))) return;
    const { error } = await supabase.from("pxs_subscribers").delete().eq("id", s.id);
    if (error) return say(error.message);
    await reload(); say("Removed");
  };
  return (
    <Card icon="mail" title="Newsletter subscribers" sub={`${count(d.subs.length)} people`} right={
      <div className="controls"><Search q={q} setQ={setQ} placeholder="Search email…" />
        <button onClick={() => download("prodxstore-subscribers.csv", [["email", "subscribed_at"], ...d.subs.map((s) => [s.email, s.created_at])])}><Icon name="download" size={15} />Export CSV</button></div>}>
      {rows.length ? (
        <div className="table-scroll"><table className="compact">
          <thead><tr><th>Email</th><th>Joined</th><th /></tr></thead>
          <tbody>{rows.map((s) => <tr key={s.id}><td>{s.email}</td><td>{when(s.created_at)}</td><td className="num"><button onClick={() => void remove(s)}><Icon name="trash" size={14} />Remove</button></td></tr>)}</tbody>
        </table></div>
      ) : <p className="muted">No subscribers yet.</p>}
    </Card>
  );
}

// ---------- Offer banner ----------
function OfferForm({ d, reload, say }: Ctx) {
  const [o, setO] = useState<Offer>(d.offer);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (o.link_url && !/^https:\/\//.test(o.link_url)) return setErr("The link must start with https://");
    const { error } = await supabase.from("pxs_settings").upsert({ key: "offer_banner", value: o, updated_at: new Date().toISOString() });
    if (error) return setErr(error.message);
    setErr(null); await reload(); say("Banner saved — live on prodxstore.com");
  };
  return (
    <Card icon="banner" title="Offer banner" sub="The thin bar at the top of prodxstore.com">
      <form className="form narrow" onSubmit={save}>
        <label className="check"><input type="checkbox" checked={o.enabled} onChange={(e) => setO({ ...o, enabled: e.target.checked })} /> Show the offer banner</label>
        <div className="row2">
          <label className="field"><span>Label</span><input maxLength={40} value={o.label} onChange={(e) => setO({ ...o, label: e.target.value })} /></label>
          <label className="field"><span>Countdown (minutes, 0 = none)</span><input type="number" min={0} max={1440} value={o.countdown_minutes} onChange={(e) => setO({ ...o, countdown_minutes: Number(e.target.value) })} /></label>
        </div>
        <label className="field"><span>Text</span><input maxLength={160} value={o.text} onChange={(e) => setO({ ...o, text: e.target.value })} /></label>
        <div className="row2">
          <label className="field"><span>Button link</span><input placeholder="https://" value={o.link_url} onChange={(e) => setO({ ...o, link_url: e.target.value })} /></label>
          <label className="field"><span>Button text</span><input maxLength={30} value={o.link_label} onChange={(e) => setO({ ...o, link_label: e.target.value })} /></label>
        </div>
        {err && <p className="tone-bad small">{err}</p>}
        <div className="actions"><button className="primary-sm"><Icon name="save" size={15} />Save banner</button></div>
      </form>
    </Card>
  );
}

