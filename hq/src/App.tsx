import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Metrics } from "./types";
import { AppSales, SystemHealth } from "./Dashboard";
import { Portfolio } from "./Portfolio";
import { Executive, Summary } from "./Executive";
import { FollowUps } from "./FollowUps";
import { Audit, Integrations, Jobs, SettingsPage, ThemePicker, Workflows } from "./System";
import { ConfirmHost } from "./confirm";
import { ago } from "./format";
import { Icon } from "./icons";
import { useTheme } from "./theme";
import { needsYou } from "./needs-you";
import { opsNeeds, useOps } from "./ops";
import { MODULES, moduleOf, pageOf, pathOf, routeFrom, type Route } from "./nav";
import { marketingScope, productRegistry, resolveProduct, salesFilter, type Scope, type StoreProductRef } from "./product-scope";
import { ProductCenter } from "./ProductCenter";
import { CommandPalette, type Command } from "./CommandPalette";
import type { StoreTab } from "./Store";
import type { MarketingPage } from "./Marketing";
import { Skeleton } from "./ui";

// Large pages load on first visit, so opening HQ doesn't download the marketing studio.
const Store = lazy(() => import("./Store").then((m) => ({ default: m.Store })));
const Reports = lazy(() => import("./Reports").then((m) => ({ default: m.Reports })));
const Marketing = lazy(() => import("./Marketing").then((m) => ({ default: m.Marketing })));

const STORE_TABS: Record<string, StoreTab> = { payments: "sales", orders: "orders", products: "products", customers: "customers", delivery: "delivery", reviews: "reviews", messages: "messages", subscribers: "subscribers", offer: "offer" };
const MARKETING_PAGES: Record<string, MarketingPage> = {
  "marketing/command": "command", "marketing/campaigns": "campaigns", "marketing/studio": "studio", "marketing/reels": "reels",
  "publishing/approvals": "approvals", "publishing/calendar": "calendar", "publishing/queue": "queue", "publishing/social": "social",
  "analytics/marketing": "marketing", "analytics/conversions": "conversions",
};
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* this visit only */ } };

const RANGES = [7, 30, 90] as const;
const REFRESH_MS = 5 * 60_000;

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="center muted">Loading…</div>;
  if (!session) return <SignIn />;
  return <Authed session={session} />;
}

function SignIn() {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="center">
      <div className="card signin">
        <img src="/icon.svg" alt="" width={56} height={56} />
        <h1>ProdX HQ</h1>
        <p className="muted">Every ProdX business in one place. Sign in with your CreatorFlow admin Google account.</p>
        <button className="primary" onClick={async () => {
          setError(null);
          const { error } = await supabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: "select_account" } },
          });
          if (error) setError(error.message);
        }}>Continue with Google</button>
        {error && <p className="tone-bad small">{error}</p>}
      </div>
    </div>
  );
}

function Authed({ session }: { session: Session }) {
  const [days, setDays] = useState<number>(() => Number(read("hq-days")) || 30);
  const [m, setM] = useState<Metrics | null>(null);
  const [error, setError] = useState<{ text: string; forbidden: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshed, setRefreshed] = useState(0);
  const [store, setStore] = useState<StoreProductRef[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [ops, reloadOps] = useOps();

  const load = useCallback(async () => {
    setLoading(true);
    const [metrics, products] = await Promise.all([
      supabase.rpc("hq_metrics", { p_days: days }),
      supabase.from("pxs_products").select("id,name,slug,is_active,show_in_store,coming_soon,category,landing_url,external_checkout_url,currency,cta_text,sales_enabled,updated_at,featured").order("display_order"),
    ]);
    setLoading(false);
    setCatalogError(products.error?.message ?? null);
    setStore((old) => (products.error ? old : (products.data ?? []) as StoreProductRef[]));
    setRefreshed((n) => n + 1);
    if (metrics.error) {
      setError({ text: metrics.error.message, forbidden: metrics.error.code === "42501" || /forbidden/i.test(metrics.error.message) });
      return;
    }
    setError(null);
    setM(metrics.data as Metrics);
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);
  const refresh = useCallback(() => { void load(); reloadOps(); }, [load, reloadOps]);

  // ---- route ----
  const [route, setRoute] = useState<Route>(() => routeFrom(location.pathname, location.search));
  const more = useRef<HTMLDialogElement>(null);
  const go = useCallback((path: string) => {
    const next = routeFrom(path);
    setRoute(next);
    if (location.pathname + location.search !== pathOf(next)) history.pushState(null, "", pathOf(next));
    more.current?.close();
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onPop = () => setRoute(routeFrom(location.pathname, location.search));
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, []);
  const page = pageOf(route)!, mod = moduleOf(route.module)!;
  useEffect(() => { document.title = `${page.label} · ProdX HQ`; }, [page]);

  // ---- preferences ----
  const [scope, setScopeState] = useState<Scope>(() => read("hq-product") || "all");
  const setScope = useCallback((v: Scope) => { setScopeState(v); write("hq-product", v); }, []);
  const registry = useMemo(() => productRegistry(store ?? []), [store]);
  const entry = useMemo(() => resolveProduct(scope, store ?? []), [scope, store]);
  const product = entry?.store;
  const filter = useMemo(() => salesFilter(scope, store ?? [], !!store && !catalogError), [scope, store, catalogError]);
  const brief = (!store || catalogError) && scope !== "all" ? "unavailable" : marketingScope(scope, store ?? []);
  const [theme, setTheme] = useTheme();
  const [narrow, setNarrow] = useState(() => read("hq-sidebar") === "narrow");
  const pickDays = useCallback((r: number) => { setDays(r); write("hq-days", String(r)); }, []);
  const signOut = useCallback(() => void supabase.auth.signOut(), []);
  // The module being browsed in the sidebar; opens with the current page.
  const [open, setOpen] = useState(route.module);
  useEffect(() => setOpen(route.module), [route.module]);

  const [palette, setPalette] = useState(false);
  const closePalette = useCallback(() => setPalette(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);
  const commands = useMemo<Command[]>(() => [
    ...MODULES.flatMap((x) => x.pages.map((p) => ({ id: `${x.id}-${p.id}`, label: p.label, group: x.label, icon: p.icon, words: p.words, run: () => go(pathOf({ module: x.id, page: p.id })) }))),
    { id: "all", label: "Show all products", group: "Product", icon: "portfolio", run: () => setScope("all") },
    ...registry.map((x) => ({ id: `p-${x.id}`, label: `Show ${x.name}`, group: "Product", icon: "portfolio" as const, run: () => setScope(x.id) })),
    { id: "refresh", label: "Refresh numbers", group: "Actions", icon: "refresh", words: "reload", run: refresh },
    ...RANGES.map((r) => ({ id: `d${r}`, label: `Show last ${r} days`, group: "Actions", icon: "calendar" as const, run: () => pickDays(r) })),
    ...(["dark", "light", "system"] as const).map((t) => ({ id: `t-${t}`, label: `Use ${t} theme`, group: "Actions", icon: t === "dark" ? "moon" as const : t === "light" ? "sun" as const : "system" as const, run: () => setTheme(t) })),
    { id: "signout", label: "Sign out", group: "Actions", icon: "signout", run: signOut },
  ], [go, refresh, pickDays, registry, setScope, setTheme, signOut]);

  // Marketing opens on first use, then stays loaded so an unsaved brief survives visiting other pages.
  const marketingPage = MARKETING_PAGES[`${route.module}/${route.page}`] ?? null;
  const [marketingUsed, setMarketingUsed] = useState(false);
  useEffect(() => { if (marketingPage) setMarketingUsed(true); }, [marketingPage]);

  const meta = session.user.user_metadata as { full_name?: string; name?: string };
  const firstName = (meta.full_name ?? meta.name ?? "").split(" ")[0] || null;

  if (error?.forbidden) {
    return (
      <div className="center">
        <div className="card signin">
          <h1>Not authorised</h1>
          <p className="muted">{session.user.email} isn't a CreatorFlow admin.</p>
          <button onClick={signOut}>Sign out</button>
        </div>
      </div>
    );
  }

  const waiting = [...(m ? needsYou(m) : []), ...opsNeeds(ops)].filter((n) => n.tone !== "good").length;
  const link = (r: Route) => ({
    href: pathOf(r),
    onClick: (e: React.MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(pathOf(r)); },
  });
  const first = (id: string): Route => ({ module: id, page: moduleOf(id)!.pages[0].id });
  const badge = (id: string) => id === "overview" && waiting > 0 && <span className="nav-count" aria-label={`${waiting} need you`}>{waiting}</span>;
  const storeTab = route.module === "commerce" ? STORE_TABS[route.page] : undefined;
  const at = `${route.module}/${route.page}`;
  const scoped = !!page.product;

  const tree = (
    <nav aria-label="Main" className="tree">
      {MODULES.map((x) => (
        <div key={x.id} className="tree-group">
          <a {...link(first(x.id))} className="nav-item" title={narrow ? x.label : undefined} aria-current={route.module === x.id ? "true" : undefined} aria-expanded={narrow ? undefined : open === x.id}
            onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); if (route.module === x.id && !narrow) setOpen(open === x.id ? "" : x.id); else go(pathOf(first(x.id))); }}>
            <Icon name={x.icon} size={17} /><span>{x.label}</span>{badge(x.id)}</a>
          {open === x.id && <div className="tree-pages">{x.pages.map((p) => (
            <a key={p.id} {...link({ module: x.id, page: p.id })} aria-current={route.module === x.id && route.page === p.id ? "page" : undefined}>{p.label}</a>))}</div>}
        </div>
      ))}
    </nav>
  );

  return (
    <div className={`shell ${narrow ? "narrow" : ""}`}>
      <aside className="side">
        <div className="brand"><img src="/icon.svg" alt="" width={32} height={32} /><div><b>ProdX HQ</b><span className="muted small">Business command center</span></div></div>
        <button className="side-search" onClick={() => setPalette(true)} aria-label="Search"><Icon name="search" size={15} /><span>Search</span><kbd>{IS_MAC ? "⌘" : "Ctrl"} K</kbd></button>
        {tree}
        <div className="side-foot">
          {!narrow && <ThemePicker theme={theme} setTheme={setTheme} short />}
          <button className="nav-item" onClick={() => { setNarrow(!narrow); write("hq-sidebar", narrow ? "wide" : "narrow"); }} title={narrow ? "Expand sidebar" : undefined} aria-label={narrow ? "Expand sidebar" : "Collapse sidebar"}><Icon name="panel" size={17} /><span>Collapse</span></button>
          <div className="muted small side-user" title={session.user.email}>{session.user.email}</div>
        </div>
      </aside>

      <div className="page">
        <header className="top">
          <div className="top-title"><span className="muted small">{mod.label}</span><h1>{page.label}</h1></div>
          <div className="controls">
            <span className="muted small updated">{m ? `Updated ${ago(m.generated_at)}` : ""}</span>
            {scoped && <select className="scope" value={entry?.id ?? scope} onChange={(e) => setScope(e.target.value)} aria-label="Product">
              <option value="all">All products</option>
              {scope !== "all" && !entry && <option value={scope}>Unavailable product</option>}
              <optgroup label="Store catalogue">{registry.filter(x=>x.store).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
              <optgroup label="Other applications">{registry.filter(x=>!x.store).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
            </select>}
            {page.days && <div className="seg" role="group" aria-label="Date range">
              {RANGES.map((r) => <button key={r} aria-pressed={days === r} className={days === r ? "on" : ""} onClick={() => pickDays(r)}>{r}d</button>)}
            </div>}
            <button className={`icon-btn ${loading ? "spin" : ""}`} onClick={refresh} disabled={loading} aria-label="Refresh numbers" title="Refresh numbers"><Icon name="refresh" size={16} /></button>
            <button className="icon-btn only-phone" onClick={() => setPalette(true)} aria-label="Search and actions"><Icon name="search" size={16} /></button>
          </div>
        </header>
        <nav className="subtabs page-tabs" aria-label={`${mod.label} pages`}>
          {mod.pages.map((p) => <a key={p.id} {...link({ module: mod.id, page: p.id })} aria-current={p.id === page.id ? "page" : undefined}><Icon name={p.icon} size={15} />{p.label}</a>)}
        </nav>
        {catalogError && <div className="alert">Catalogue unavailable: {catalogError} <button className="link" onClick={refresh}>Try again</button></div>}
        {error && <div className="alert">Couldn't load the CreatorFlow AI numbers: {error.text} <button className="link" onClick={refresh}>Try again</button></div>}
        <Suspense fallback={<Skeleton />}>
          {at === "commerce/registry" && <ProductCenter store={store} error={catalogError} setScope={setScope} go={go} refresh={refresh} />}
          {at === "overview/executive" && <Executive key={scope} scope={scope} m={m} metricsFailed={!!error} ops={ops} days={days} product={product} setScope={setScope} filter={filter} store={catalogError ? null : store} name={firstName} go={go} refreshed={refreshed} />}
          {at === "overview/summary" && <Summary m={m} />}
          {at === "commerce/revenue" && (filter.kind === "unavailable" ? <ScopeUnavailable reason={filter.reason} reset={() => setScope("all")} /> : <Portfolio key={scope} filter={filter} />)}
          {storeTab && (scoped && scope !== "all" && (storeTab === "products" ? !product || !!catalogError : filter.kind !== "product")
            ? <ScopeUnavailable reason={storeTab === "products" ? "No verified store listing for this selection." : filter.kind === "unavailable" ? filter.reason : "This page shows store checkout only. See the app's business ledger under Revenue."} reset={() => setScope("all")} />
            : <Store key={scope} tab={storeTab} days={days} refreshed={String(refreshed)} onCatalogChange={refresh} filter={!scoped ? {kind:"all"} : storeTab === "products" && product ? { kind: "product", id: product.id, name: product.name } : filter} />)}
          {at === "commerce/followups" && <FollowUps m={m} days={days} refreshed={refreshed} />}
          {at === "analytics/sales" && (m ? <AppSales m={m} /> : !error && <Skeleton />)}
          {at === "automation/workflows" && <Workflows m={m} ops={ops} go={go} />}
          {at === "automation/jobs" && <Jobs />}
          {at === "automation/reports" && <Reports />}
          {at === "system/health" && (m ? <SystemHealth m={m} /> : !error && <Skeleton />)}
          {at === "system/integrations" && <Integrations m={m} ops={ops} go={go} />}
          {at === "system/audit" && <Audit />}
          {at === "system/settings" && <SettingsPage theme={theme} setTheme={setTheme} days={days} setDays={pickDays} ranges={RANGES} email={session.user.email} signOut={signOut} go={go} />}
          {marketingPage && scoped && brief === "unavailable" && <ScopeUnavailable reason="No unambiguous marketing mapping for this product. Use Product Center to review its listing and destination." reset={() => setScope("all")} />}
          {(marketingUsed || marketingPage) && <Marketing key={session.user.id} page={marketingPage && scoped && brief === "unavailable" ? null : marketingPage} scope={brief === "unavailable" ? "all" : brief} ops={ops} reloadOps={reloadOps} metrics={m} go={go} />}
        </Suspense>
        <footer className="muted small">Live from the ProdXStore database. Refreshes every 5 minutes. Times in IST.</footer>
      </div>

      <nav className="bottom" aria-label="Main">
        {["overview", "commerce", "marketing", "publishing"].map((id) => {
          const x = moduleOf(id)!;
          return <a key={id} {...link(first(id))} className="nav-item" aria-current={route.module === id ? "true" : undefined}><Icon name={x.icon} size={20} /><span>{x.label}</span>{badge(id)}</a>;
        })}
        <button className="nav-item" onClick={() => more.current?.showModal()} aria-current={["analytics", "automation", "system"].includes(route.module) ? "true" : undefined}><Icon name="menu" size={20} /><span>More</span></button>
      </nav>
      <dialog ref={more} className="drawer" aria-label="All pages" onMouseDown={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="drawer-box"><div className="drawer-head"><b>All pages</b><button className="icon-btn" aria-label="Close" onClick={() => more.current?.close()}><Icon name="close" size={16} /></button></div>
          {tree}<ThemePicker theme={theme} setTheme={setTheme} /></div>
      </dialog>
      <CommandPalette open={palette} onClose={closePalette} commands={commands} />
      <ConfirmHost />
    </div>
  );
}

const IS_MAC = /mac|iphone|ipad/i.test(navigator.userAgent);


function ScopeUnavailable({reason,reset}:{reason:string;reset:()=>void}) { return <section className="card"><div className="empty"><Icon name="portfolio" size={24}/><b>Product data unavailable</b><span className="muted">{reason}</span><button onClick={reset}>Show all products explicitly</button></div></section>; }
