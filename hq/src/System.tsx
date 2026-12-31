// Automation and System pages. They list what really runs; where HQ can't see something, the page says so.
import { useEffect, useState } from "react";
import type { Metrics } from "./types";
import { supabase } from "./supabase";
import { ago, count } from "./format";
import { connections, marketingApi, type Ops } from "./ops";
import { MarketingReadiness } from "./MarketingReadiness";
import type { ThemeChoice } from "./theme";
import { Icon, type IconName } from "./icons";
import { Card, Status, type Tone } from "./ui";

type Go = (path: string) => void;

// ---------- Automation ----------
export function Workflows({ m, ops, go }: { m: Metrics | null; ops: Ops; go: Go }) {
  const r = ops.reports, rd = ops.readiness;
  const on = (v: boolean | undefined): [Tone, string] => (r === undefined ? ["idle", "Checking…"] : r === null ? ["idle", "Unknown"] : v ? (ops.recipients === 0 ? ["warn", "On, no recipient"] : ["good", "On"]) : ["idle", "Off"]);
  const asked = m ? m.support.answered_by_agent + m.support.sent_to_admin : 0;
  const flows: Array<{ icon: IconName; name: string; what: string; state: [Tone, string]; to: string; action: string }> = [
    { icon: "send", name: "Daily business report", what: "Yesterday's numbers for every business, sent to your Telegram.", state: on(r?.daily_enabled), to: "/automation/reports", action: "Change" },
    { icon: "bag", name: "Purchase alerts", what: "A private Telegram message for each successful purchase.", state: on(r?.alert_purchase), to: "/automation/reports", action: "Change" },
    { icon: "delivery", name: "Failed delivery alerts", what: "Tells you when a paid item or its email isn't delivered.", state: on(r?.alert_fulfillment_failed), to: "/automation/reports", action: "Change" },
    { icon: "card", name: "Payment problem alerts", what: "Failed payments, refunds to review and webhook errors.", state: on(r?.alert_payment_issue), to: "/automation/reports", action: "Change" },
    { icon: "support", name: "Support assistant", what: m ? `Telegram and in-app chat. Answered ${count(m.support.answered_by_agent)}, passed ${count(m.support.sent_to_admin)} to you in the last ${m.days} days.` : "Telegram and in-app chat.", state: !m ? ["idle", "Checking…"] : asked ? ["good", "Active"] : ["idle", "No activity"], to: "/system/health", action: "View" },
    { icon: "clock", name: "Publishing dry runs", what: "Practises the publishing queue in the background. Nothing is posted.", state: rd === undefined ? ["idle", "Checking…"] : rd === null ? ["idle", "Unknown"] : rd.backgroundDryRunEnabled ? ["good", "On"] : ["idle", "Off"], to: "/publishing/queue", action: "View" },
  ];
  return (
    <main className="grid"><Card icon="workflow" title="Workflows" sub="Everything that runs by itself for your businesses">
      <ul className="rows">{flows.map((f) => (
        <li key={f.name}><button onClick={() => go(f.to)}><span className="row-icon"><Icon name={f.icon} size={17} /></span>
          <span><b>{f.name}</b><span className="muted small">{f.what}</span></span><Status tone={f.state[0]}>{f.state[1]}</Status><span className="muted small row-action">{f.action}</span><Icon name="arrow" size={15} /></button></li>
      ))}</ul></Card></main>
  );
}

type Sent = { kind: string; status: string; trigger: string; created_at: string; report_date?: string | null; alert_type?: string | null; last_error?: string | null };
export function Jobs() {
  const [rows, setRows] = useState<Sent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void supabase.from("hq_report_deliveries").select("kind,status,trigger,created_at").order("created_at", { ascending: false }).limit(200)
      .then(({ data, error }) => { if (alive) { setFailed(!!error); setRows((data ?? []) as Sent[]); } });
    return () => { alive = false; };
  }, []);
  const last = (kind: string) => rows?.find((r) => r.kind === kind);
  const seen = (kind: string, none: string) => { const r = last(kind); return failed ? "Couldn't be checked" : !rows ? "Checking…" : r ? `Last ${kind === "daily" ? "report" : "alert"} ${ago(r.created_at)}, ${r.status}` : none; };
  const jobs = [
    ["Publish scheduled posts", "Every 5 minutes", "Posts from the CreatorFlow calendar when they are due", "Not visible to HQ"],
    ["HQ alerts", "Every 5 minutes", "Purchase, delivery and payment alerts on Telegram", seen("alert", "No alert sent yet")],
    ["Auto-DM worker", "Every minute", "Instagram auto-replies from your DM rules", "Not visible to HQ"],
    ["Agents and daily report", "Daily at 08:10 IST", "Runs the product, QA and ops agents, then the daily report", seen("daily", "No report sent yet")],
    ["Yearly plan credit refill", "Daily at 06:00 IST", "Adds monthly credits for yearly subscribers", "Not visible to HQ"],
  ];
  return (
    <main className="grid"><Card icon="clock" title="Scheduled jobs" sub="Jobs defined in your database. HQ shows the last result only where a record exists.">
      <div className="table-scroll"><table><thead><tr><th>Job</th><th>Runs</th><th>What it does</th><th>Last result</th></tr></thead>
        <tbody>{jobs.map(([n, when, what, result]) => <tr key={n}><td><b>{n}</b></td><td>{when}</td><td>{what}</td><td className={result.startsWith("Last") ? "" : "muted"}>{result}</td></tr>)}</tbody></table></div>
    </Card></main>
  );
}

// ---------- System ----------
export function Integrations({ m, ops, go }: { m: Metrics | null; ops: Ops; go: Go }) {
  return (
    <main className="grid">
      <Card icon="plug" title="Integrations" sub="Services HQ and CreatorFlow AI depend on">
        <div className="socials">{connections(m, ops).map((c) => (
          <div key={c.id} className="social"><div className="social-head"><span className="row-icon"><Icon name={c.icon} size={18} /></span><div><b>{c.name}</b><div className="muted small">{c.detail}</div></div><Status tone={c.tone}>{c.status}</Status></div>
            {c.id !== "render" && <button className="wide-btn" onClick={() => go(c.to)}>Open</button>}</div>
        ))}</div>
      </Card>
      <MarketingReadiness api={marketingApi} />
    </main>
  );
}

type Entry = { id: string; at: string; source: string; icon: IconName; what: string; tone: Tone; status: string; note: string | null };
export function Audit() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [only, setOnly] = useState<"all" | "problems">("all");
  useEffect(() => {
    let alive = true;
    void Promise.all([
      // Payload and header columns are left out on purpose: they hold buyers' personal data.
      supabase.from("razorpay_webhook_events").select("id,event_type,razorpay_payment_id,signature_verified,http_status,error_message,created_at").order("created_at", { ascending: false }).limit(100),
      supabase.from("hq_report_deliveries").select("id,kind,alert_type,report_date,status,last_error,trigger,created_at").order("created_at", { ascending: false }).limit(100),
    ]).then(([w, d]) => {
      if (!alive) return;
      const failed = w.error ?? d.error;
      if (failed) setError(failed.message);
      const hooks = ((w.data ?? []) as Array<{ id: string; event_type: string | null; razorpay_payment_id: string | null; signature_verified: boolean; http_status: number; error_message: string | null; created_at: string }>).map((x): Entry => {
        const ok = x.http_status < 400 && !x.error_message;
        return { id: `w${x.id}`, at: x.created_at, source: "Razorpay", icon: "card", what: x.event_type ?? "Webhook", tone: ok ? "good" : "bad", status: ok ? "Accepted" : `Rejected (${x.http_status})`, note: x.error_message ?? x.razorpay_payment_id };
      });
      const sent = ((d.data ?? []) as Array<Sent & { id: string }>).map((x): Entry => ({
        id: `d${x.id}`, at: x.created_at, source: "Telegram", icon: "send", what: x.kind === "daily" ? `Daily report ${x.report_date ?? ""}` : x.kind === "alert" ? `Alert: ${(x.alert_type ?? "").replace(/_/g, " ")}` : "Test message",
        tone: x.status === "sent" ? "good" : x.status === "failed" ? "bad" : "idle", status: x.status[0].toUpperCase() + x.status.slice(1), note: x.last_error ?? x.trigger }));
      setRows([...hooks, ...sent].sort((a, b) => b.at.localeCompare(a.at)));
    });
    return () => { alive = false; };
  }, []);
  const shown = rows?.filter((r) => only === "all" || r.tone === "bad");
  return (
    <main className="grid">
      {error && <div className="alert">Part of the log couldn't be loaded: {error}</div>}
      <Card icon="history" title="Audit log" sub="The latest 100 Razorpay webhooks and 100 Telegram deliveries. Changes made inside HQ aren't recorded yet."
        right={<div className="seg" role="group" aria-label="Show">{(["all", "problems"] as const).map((k) => <button key={k} className={only === k ? "on" : ""} aria-pressed={only === k} onClick={() => setOnly(k)}>{k === "all" ? "All" : "Problems"}</button>)}</div>}>
        {!shown ? <div className="skel chart" /> : !shown.length ? <div className="empty"><Icon name="check" size={22} /><b>{only === "problems" ? "No problems logged" : "Nothing logged yet"}</b></div> : (
          <div className="table-scroll"><table className="compact"><thead><tr><th>When</th><th>Source</th><th>Event</th><th>Result</th><th>Details</th></tr></thead>
            <tbody>{shown.map((r) => <tr key={r.id}><td title={new Date(r.at).toLocaleString("en-IN")}>{ago(r.at)}</td><td><span className="with-icon"><Icon name={r.icon} size={14} />{r.source}</span></td><td>{r.what}</td><td><Status tone={r.tone}>{r.status}</Status></td><td className="muted small">{r.note ?? ""}</td></tr>)}</tbody></table></div>
        )}
      </Card>
    </main>
  );
}

const THEMES: Array<[ThemeChoice, string, IconName]> = [["dark", "Dark", "moon"], ["light", "Light", "sun"], ["system", "System", "system"]];
export function ThemePicker({ theme, setTheme, short }: { theme: ThemeChoice; setTheme: (t: ThemeChoice) => void; short?: boolean }) {
  return <div className="seg themes" role="group" aria-label="Theme">{THEMES.map(([k, label, icon]) => (
    <button key={k} className={theme === k ? "on" : ""} aria-pressed={theme === k} aria-label={`${label} theme`} title={`${label} theme`} onClick={() => setTheme(k)}><Icon name={icon} size={15} />{!short && label}</button>))}</div>;
}

export function SettingsPage({ theme, setTheme, days, setDays, ranges, email, signOut, go }: {
  theme: ThemeChoice; setTheme: (t: ThemeChoice) => void; days: number; setDays: (d: number) => void; ranges: readonly number[]; email: string | undefined; signOut: () => void; go: Go;
}) {
  return (
    <main className="grid">
      <Card icon="settings" title="Display" sub="Saved on this device">
        <div className="setting"><div><b>Theme</b><div className="muted small">System follows your phone or computer</div></div><ThemePicker theme={theme} setTheme={setTheme} /></div>
        <div className="setting"><div><b>Default period</b><div className="muted small">Used on every page with a day range</div></div>
          <div className="seg" role="group" aria-label="Default period">{ranges.map((r) => <button key={r} className={days === r ? "on" : ""} aria-pressed={days === r} onClick={() => setDays(r)}>{r} days</button>)}</div></div>
      </Card>
      <Card icon="building" title="Business setup">
        <ul className="rows">
          {([["/commerce/revenue", "Businesses, costs and ad spend", "Add a business or enter costs in Revenue", "building"], ["/automation/reports", "Telegram reports and alerts", "Recipients, times and which alerts are on", "send"], ["/system/integrations", "Integrations", "What is connected and what needs setup", "plug"]] as const).map(([to, name, what, icon]) => (
            <li key={to}><button onClick={() => go(to)}><span className="row-icon"><Icon name={icon} size={17} /></span><span><b>{name}</b><span className="muted small">{what}</span></span><Icon name="arrow" size={15} /></button></li>))}
        </ul>
      </Card>
      <Card icon="users" title="Account"><div className="setting"><div><b>{email}</b><div className="muted small">Signed in with Google as an admin</div></div><button onClick={signOut}><Icon name="signout" size={15} />Sign out</button></div></Card>
    </main>
  );
}
