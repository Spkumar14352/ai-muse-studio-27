import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Metrics } from "./types";
import { Dashboard } from "./Dashboard";
import { LeadsCard } from "./Leads";
import { Store } from "./Store";
import { Portfolio, fetchPortfolio, istToday } from "./Portfolio";
import { Reports } from "./Reports";
import { Marketing } from "./Marketing";
import { ConfirmHost } from "./confirm";
import { ago } from "./format";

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
        <h1>CreatorFlow HQ</h1>
        <p className="muted">Owner dashboard. Sign in with your CreatorFlow admin Google account.</p>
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
  const go = (s: Section) => { setSection(s); history.pushState(null, "", s === "creatorflow" ? "/" : `/${s}`); };
  useEffect(() => {
    const onPop = () => setSection(sectionFromPath());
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

  return (
    <div className="page">
      <nav className="top">
        <div className="brand"><img src="/icon.svg" alt="" width={28} height={28} /><b>ProdXStore HQ</b>
          <div className="seg sections" role="group" aria-label="Section">
            <button className={section === "creatorflow" ? "on" : ""} aria-pressed={section === "creatorflow"} onClick={() => go("creatorflow")}>CreatorFlow AI</button>
            <button className={section === "store" ? "on" : ""} aria-pressed={section === "store"} onClick={() => go("store")}>Store</button>
            <button className={section === "portfolio" ? "on" : ""} aria-pressed={section === "portfolio"} onClick={() => go("portfolio")}>Portfolio</button>
            <button className={section === "reports" ? "on" : ""} aria-pressed={section === "reports"} onClick={() => go("reports")}>Reports</button>
            <button className={section === "marketing" ? "on" : ""} aria-pressed={section === "marketing"} onClick={() => go("marketing")}>Marketing</button>
          </div>
        </div>
        <div className="controls">
          {(section === "creatorflow" || section === "store") && <div className="seg" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button key={r} aria-pressed={days === r} className={days === r ? "on" : ""}
                onClick={() => { setDays(r); localStorage.setItem("hq-days", String(r)); }}>{r}d</button>
            ))}
          </div>}
          <button onClick={() => void load()} disabled={loading} title="Refresh">{loading ? "…" : "↻"}</button>
          <span className="muted small updated">{m ? `Updated ${ago(m.generated_at)}` : ""}</span>
          <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </nav>
      {error && <div className="alert">Couldn't load the numbers: {error.text}</div>}
      {!m && !error && <div className="center muted">Loading numbers…</div>}
      {(section === "creatorflow" || section === "store") && <RevenueStrip strip={strip} error={stripError} days={days} />}
      {section === "creatorflow" && m && <Dashboard m={m} name={firstName} />}
      {section === "creatorflow" && m && <main className="grid"><LeadsCard days={days} /></main>}
      {section === "store" && <Store days={days} />}
      {section === "portfolio" && <Portfolio />}
      {section === "reports" && <Reports />}
      {section === "marketing" && m && !error && <Marketing key={session.user.id} />}
      <ConfirmHost />
      <footer className="muted small">Live from the ProdXStore database · refreshes every 5 minutes · times in IST</footer>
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
    <section className="tiles revenue-strip" aria-label="All revenue">
      {rows.map((r) => (
        <div className="tile" key={r.label}>
          <span className="muted small">All revenue · {r.label}</span>
          <span className="hero">{r.p ? inr(r.p.totals.gross_paise) : "…"}</span>
          <span className="small muted">{r.p ? r.p.businesses.map((b) => `${b.name} ${inr(b.revenue.gross_paise)}`).join(" · ") : ""}
            {r.p && r.p.totals.refunds_paise > 0 ? ` · refunds ${inr(r.p.totals.refunds_paise)}` : ""}</span>
        </div>
      ))}
    </section>
  );
}
