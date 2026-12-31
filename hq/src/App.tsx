import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Metrics } from "./types";
import { Dashboard } from "./Dashboard";
import { Portfolio, fetchPortfolio, istToday } from "./Portfolio";
import { ConfirmHost } from "./confirm";
import { ago } from "./format";
import { Icon, type IconName } from "./icons";
import { useTheme } from "./theme";
import { needsYou } from "./needs-you";
import { CommandPalette, type Command } from "./CommandPalette";

// Pages load on first visit, so opening HQ doesn't download the marketing studio.
const Store = lazy(() => import("./Store").then((m) => ({ default: m.Store })));
const Reports = lazy(() => import("./Reports").then((m) => ({ default: m.Reports })));
const Marketing = lazy(() => import("./Marketing").then((m) => ({ default: m.Marketing })));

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
        <h1>ProdXStore HQ</h1>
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
  const [days, setDays] = useState<number>(() => Number(localStorage.getItem("hq-days")) || 30);
  const [m, setM] = useState<Metrics | null>(null);
  const [error, setError] = useState<{ text: string; forbidden: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc("hq_metrics", { p_days: days });
    setLoading(false);
    if (error) {
      setError({ text: error.message, forbidden: error.code === "42501" || /forbidden/i.test(error.message) });
      return;
    }
    setError(null);
    setM(data as Metrics);
  }, [days]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, REFRESH_MS);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  const [section, setSection] = useState<Section>(sectionFromPath);
  // Bumped on every navigation so a page opened with ?tab= or ?view= starts on that tab.
  const [visit, setVisit] = useState(0);
  const go = useCallback((s: Section, query = "") => {
    setSection(s); setVisit((n) => n + 1);
    history.pushState(null, "", (s === "creatorflow" ? "/" : `/${s}`) + query);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onPop = () => { setSection(sectionFromPath()); setVisit((n) => n + 1); };
    window.addEventListener("popstate", onPop); return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [strip, setStrip] = useState<Strip | null>(null);
  const [stripError, setStripError] = useState<string | null>(null);
  useEffect(() => {
    // Server-side, de-duplicated, live-only totals across every registered business.
    const month = `${istToday().slice(0, 8)}01`;
    void Promise.all([
      fetchPortfolio(istToday(), istToday()), fetchPortfolio(istToday(-(days - 1)), istToday()), fetchPortfolio(month, istToday()),
    ]).then(([t, r, mo]) => { setStrip({ today: t, range: r, month: mo }); setStripError(null); })
      .catch((e: Error) => { setStrip(null); setStripError(e.message); });
  }, [days, m]);

  const [theme, toggleTheme] = useTheme();
  const [palette, setPalette] = useState(false);
  const closePalette = useCallback(() => setPalette(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);
  const pickDays = useCallback((r: number) => { setDays(r); localStorage.setItem("hq-days", String(r)); }, []);
  const commands = useMemo<Command[]>(() => [
    ...NAV.map((n) => ({ id: n.id, label: n.label, group: "Pages", icon: n.icon, run: () => go(n.id) })),
    { id: "customers", label: "Customers and leads", group: "CreatorFlow AI", icon: "pulse", words: "hot churn checkout", run: () => go("creatorflow", "?view=customers") },
    { id: "health", label: "System health", group: "CreatorFlow AI", icon: "pulse", words: "failures webhooks payments support errors", run: () => go("creatorflow", "?view=health") },
    ...[["sales", "Sales"], ["orders", "Orders"], ["delivery", "Delivery"], ["customers", "Store customers"], ["products", "Products"], ["reviews", "Reviews"], ["messages", "Messages"], ["subscribers", "Subscribers"], ["offer", "Offer banner"]]
      .map(([id, label]) => ({ id: `store-${id}`, label, group: "Store", icon: "store" as const, run: () => go("store", `?tab=${id}`) })),
    { id: "refresh", label: "Refresh numbers", group: "Actions", icon: "refresh", words: "reload", run: () => void load() },
    ...RANGES.map((r) => ({ id: `d${r}`, label: `Show last ${r} days`, group: "Actions", icon: "pulse" as const, run: () => pickDays(r) })),
    { id: "theme", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", group: "Actions", icon: theme === "dark" ? "sun" : "moon", run: toggleTheme },
    { id: "signout", label: "Sign out", group: "Actions", icon: "signout", run: () => void supabase.auth.signOut() },
  ], [go, load, pickDays, theme, toggleTheme]);

  const meta = session.user.user_metadata as { full_name?: string; name?: string };
  const firstName = (meta.full_name ?? meta.name ?? "").split(" ")[0] || null;

  if (error?.forbidden) {
    return (
      <div className="center">
        <div className="card signin">
          <h1>Not authorised</h1>
          <p className="muted">{session.user.email} isn't a CreatorFlow admin.</p>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }

  const page = NAV.find((n) => n.id === section)!;
  const ranged = section === "creatorflow" || section === "store";
  const waiting = m ? needsYou(m).filter((n) => n.tone !== "good").length : 0;
  const nav = (where: "side" | "bottom") => NAV.map((n) => (
    <a key={n.id} href={n.id === "creatorflow" ? "/" : `/${n.id}`} className="nav-item" aria-current={section === n.id ? "page" : undefined}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(n.id); }}>
      <Icon name={n.icon} size={where === "side" ? 17 : 20} /><span>{where === "side" ? n.label : n.short}</span>
      {n.id === "creatorflow" && waiting > 0 && <span className="nav-count" aria-label={`${waiting} need you`}>{waiting}</span>}
    </a>
  ));

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><img src="/icon.svg" alt="" width={28} height={28} /><b>ProdXStore HQ</b></div>
        <button className="side-search" onClick={() => setPalette(true)}><Icon name="search" size={15} /><span>Search</span><kbd>{IS_MAC ? "⌘" : "Ctrl"} K</kbd></button>
        <nav aria-label="Main">{nav("side")}</nav>
        <div className="side-foot">
          <button className="nav-item" onClick={toggleTheme}><Icon name={theme === "dark" ? "sun" : "moon"} size={17} /><span>{theme === "dark" ? "Light theme" : "Dark theme"}</span></button>
          <button className="nav-item" onClick={() => supabase.auth.signOut()}><Icon name="signout" size={17} /><span>Sign out</span></button>
          <div className="muted small side-user" title={session.user.email}>{session.user.email}</div>
        </div>
      </aside>

      <div className="page">
        <header className="top">
          <h1>{page.label}</h1>
          <div className="controls">
            <span className="muted small updated">{ranged && m ? `Updated ${ago(m.generated_at)}` : ""}</span>
            {ranged && <div className="seg" role="group" aria-label="Date range">
              {RANGES.map((r) => <button key={r} aria-pressed={days === r} className={days === r ? "on" : ""} onClick={() => pickDays(r)}>{r}d</button>)}
            </div>}
            {ranged && <button className={`icon-btn ${loading ? "spin" : ""}`} onClick={() => void load()} disabled={loading} aria-label="Refresh numbers" title="Refresh numbers"><Icon name="refresh" size={16} /></button>}
            <button className="icon-btn only-phone" onClick={() => setPalette(true)} aria-label="Search and actions"><Icon name="search" size={16} /></button>
          </div>
        </header>
        {error && <div className="alert">Couldn't load the CreatorFlow AI numbers: {error.text} <button className="link" onClick={() => void load()}>Try again</button></div>}
        {ranged && <RevenueStrip strip={strip} error={stripError} days={days} />}
        <Suspense fallback={<Skeleton />}>
          {section === "creatorflow" && (m ? <Dashboard key={visit} m={m} name={firstName} /> : !error && <Skeleton />)}
          {section === "store" && <Store key={visit} days={days} refreshed={m?.generated_at} />}
          {section === "portfolio" && <Portfolio />}
          {section === "reports" && <Reports />}
          {section === "marketing" && (m && !error ? <Marketing key={session.user.id} /> : !error && <Skeleton />)}
        </Suspense>
        <footer className="muted small">Live from the ProdXStore database. Refreshes every 5 minutes. Times in IST.</footer>
      </div>

      <nav className="bottom" aria-label="Main">{nav("bottom")}</nav>
      <CommandPalette open={palette} onClose={closePalette} commands={commands} />
      <ConfirmHost />
    </div>
  );
}

const IS_MAC = /mac|iphone|ipad/i.test(navigator.userAgent);
const NAV: Array<{ id: Section; label: string; short: string; icon: IconName }> = [
  { id: "creatorflow", label: "CreatorFlow AI", short: "App", icon: "pulse" },
  { id: "store", label: "Store", short: "Store", icon: "store" },
  { id: "portfolio", label: "Portfolio", short: "Portfolio", icon: "portfolio" },
  { id: "marketing", label: "Marketing", short: "Marketing", icon: "marketing" },
  { id: "reports", label: "Reports", short: "Reports", icon: "reports" },
];

/** Page-shaped placeholder, so content doesn't jump when the numbers arrive. */
export function Skeleton() {
  return (
    <div className="grid" role="status" aria-label="Loading">
      <div className="lead"><div className="skel tall" /><div className="skel tall" /></div>
      <div className="skel" /><div className="skel tall" />
    </div>
  );
}

type Section = "creatorflow" | "store" | "portfolio" | "reports" | "marketing";
function sectionFromPath(): Section {
  const p = location.pathname;
  return p.startsWith("/store") ? "store" : p.startsWith("/portfolio") ? "portfolio" : p.startsWith("/reports") ? "reports" : p.startsWith("/marketing") ? "marketing" : "creatorflow";
}
type Strip = Record<"today" | "range" | "month", Awaited<ReturnType<typeof fetchPortfolio>>>;
const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

/** One revenue view across every registered business (server-side, payments in two systems counted once, live only). */
function RevenueStrip({ strip, error, days }: { strip: Strip | null; error: string | null; days: number }) {
  if (error) return <div className="alert">Couldn't load portfolio totals: {error}</div>;
  const rows = [
    { label: "Today", p: strip?.today }, { label: `Last ${days} days`, p: strip?.range }, { label: "This month", p: strip?.month },
  ];
  return (
    <section className="all-revenue" aria-label="Revenue across all businesses">
      <span className="all-revenue-title">All businesses</span>
      {rows.map((r) => (
        <div key={r.label} title={r.p ? r.p.businesses.map((b) => `${b.name} ${inr(b.revenue.gross_paise)}`).join(" · ") : undefined}>
          <span className="muted small">{r.label}</span> <b>{r.p ? inr(r.p.totals.gross_paise) : "…"}</b>
          {r.p && r.p.totals.refunds_paise > 0 && <span className="muted small refunded"> {inr(r.p.totals.refunds_paise)} refunded</span>}
        </div>
      ))}
    </section>
  );
}
