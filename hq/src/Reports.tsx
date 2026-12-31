// Reports: the consolidated daily Telegram report and alerts. Settings and the recipient
// allowlist are stored in Supabase (admin-only RLS); anything that touches Telegram goes
// through the CreatorFlow server (/api/hq/reports), which holds the bot token.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import { confirmDialog } from "./confirm";
import { ago } from "./format";
import { istToday } from "./Portfolio";
import { Icon, type IconName } from "./icons";

const API = ((import.meta.env.VITE_CF_API_URL as string | undefined) ?? "https://creatorflowai.prodxstore.com").replace(/\/+$/, "");

type Settings = {
  daily_enabled: boolean; send_time: string; timezone: string;
  alert_purchase: boolean; alert_fulfillment_failed: boolean; alert_payment_issue: boolean;
  alerts_since: string | null; updated_at: string;
};
type Recipient = { user_id: string; label: string | null; email: string | null; active: boolean; receives_daily: boolean; receives_alerts: boolean; is_admin: boolean; telegram_linked: boolean; telegram_username: string | null };
type Candidate = { user_id: string; email: string | null; telegram_linked: boolean };
type Delivery = {
  id: string; kind: "daily" | "alert" | "test"; alert_type: string | null; report_date: string | null; recipient_user_id: string;
  status: "sending" | "sent" | "failed" | "skipped"; attempts: number; last_error: string | null; trigger: string; created_at: string; sent_at: string | null; body: string | null;
};

export async function reportsApi<T = Record<string, unknown>>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${API}/api/hq/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify({ action, ...extra }),
  });
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || !j.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
  return j;
}

function Card({ icon, title, sub, right, children }: { icon: IconName; title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header><div><h2><Icon name={icon} size={16} />{title}</h2>{sub && <span className="muted small">{sub}</span>}</div>{right}</header>
      {children}
    </section>
  );
}

const ISSUE_LABELS: Record<string, string> = {
  failed_store_payments: "Failed store payments", failed_fulfillment_items: "Items whose delivery failed",
  undelivered_paid_items: "Paid items not delivered (over 1 h)", failed_delivery_emails: "Delivery emails failed",
  refunds_needing_review: "Refunds needing review", failed_app_payments: "Failed CreatorFlowAI payments",
  webhook_errors: "Razorpay webhook errors", subscription_payment_issues: "Subscriptions with payment issues",
  failed_report_deliveries: "Report messages not delivered",
};

export function Reports() {
  const [s, setS] = useState<Settings | null>(null);
  const [recips, setRecips] = useState<Recipient[]>([]);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [hist, setHist] = useState<Delivery[]>([]);
  const [issues, setIssues] = useState<Record<string, number> | null>(null);
  const [preview, setPreview] = useState<{ date: string; text: string } | null>(null);
  const [date, setDate] = useState(istToday(-1));
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ code: string; botUsername: string | null } | null>(null);
  const [me, setMe] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [st, r, c, h, i, u] = await Promise.all([
      supabase.from("hq_report_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.rpc("hq_report_recipient_status"),
      supabase.rpc("hq_report_admin_candidates"),
      supabase.from("hq_report_deliveries").select("id,kind,alert_type,report_date,recipient_user_id,status,attempts,last_error,trigger,created_at,sent_at,body").order("created_at", { ascending: false }).limit(100),
      supabase.rpc("hq_ops_issues", { p_from: istToday(-1), p_to: istToday() }),
      supabase.auth.getUser(),
    ]);
    const err = st.error ?? r.error ?? h.error;
    if (err) { setError(/hq_report|does not exist/.test(err.message) ? "Reports aren't set up on this database yet (migration 20261223160000_hq_reports.sql)." : err.message); return; }
    setError(null);
    setS(st.data as Settings); setRecips((r.data ?? []) as Recipient[]); setCands((c.data ?? []) as Candidate[]);
    setHist((h.data ?? []) as Delivery[]); setIssues((i.data ?? null) as Record<string, number> | null); setMe(u.data.user?.id ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3000); return () => clearTimeout(t); }, [toast]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try { await fn(); } catch (e) { setToast((e as Error).message); }
    setBusy(null);
  };
  const save = (patch: Partial<Settings>, ask?: { title: string; body: string }) => run("save", async () => {
    if (ask && !(await confirmDialog({ ...ask, confirmLabel: "Turn on" }))) return;
    const { error } = await supabase.from("hq_report_settings").update(patch).eq("id", 1);
    if (error) throw new Error(error.message);
    setToast("Saved"); await load();
  });
  const live = (what: string) => ({
    title: `Turn on ${what}?`,
    body: "This sends real Telegram messages with business figures to the allowlisted owner recipients, in a private chat.",
  });

  if (error) return <main className="grid"><div className="alert">{error}</div></main>;
  if (!s) return <div className="center muted">Loading reports…</div>;

  const linkedRecipients = recips.filter((r) => r.active && r.is_admin && r.telegram_linked);
  const meRecipient = recips.find((r) => r.user_id === me);
  const emailOf = (id: string) => recips.find((r) => r.user_id === id)?.email ?? cands.find((c) => c.user_id === id)?.email ?? id.slice(0, 8);

  return (
    <main className="grid">
      <Card icon="send" title="Daily business report" sub="Yesterday's numbers for every business, in a private Telegram message from the CreatorFlow bot">
        <div className="settings">
          <label className="switch"><input type="checkbox" checked={s.daily_enabled}
            onChange={(e) => void save({ daily_enabled: e.target.checked }, e.target.checked ? live("the daily report") : undefined)} disabled={!!busy} />
            <span><b>Send the daily report</b><br /><span className="muted small">{s.daily_enabled ? "On" : "Off"} · previous calendar day, IST · live payments only</span></span></label>
          <label>Send at (IST)
            <input type="time" value={s.send_time.slice(0, 5)} step={300} onChange={(e) => void save({ send_time: e.target.value })} disabled={!!busy} />
            <span className="muted small">The 08:10 daily job always runs. Another time needs the 5-minute job (see the PR).</span></label>
        </div>
        <div className="actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <input type="date" value={date} max={istToday()} onChange={(e) => setDate(e.target.value)} aria-label="Report date" />
          <button onClick={() => void run("preview", async () => setPreview(await reportsApi<{ date: string; text: string }>("preview", { date })))} disabled={!!busy}>
            <Icon name="view" size={15} />{busy === "preview" ? "Loading…" : "Preview"}</button>
          <button onClick={() => void run("test", async () => {
            const r = await reportsApi<{ result: { status: string; error?: string } }>("test");
            setToast(r.result.status === "sent" ? "Test message sent to your Telegram" : r.result.status === "not_linked" ? "Link your Telegram first" : `Not sent: ${r.result.error ?? r.result.status}`);
            await load();
          })} disabled={!!busy}><Icon name="message" size={15} />{busy === "test" ? "Sending…" : "Send me a test message"}</button>
          <button className="primary" disabled={!!busy || !linkedRecipients.length} title={linkedRecipients.length ? "" : "Add a linked recipient first"}
            onClick={() => void run("send", async () => {
              if (!(await confirmDialog({ title: `Send the ${date} report now?`, body: `Goes to ${linkedRecipients.length} recipient(s) on Telegram. A day's report is only ever sent once per person.`, confirmLabel: "Send now" }))) return;
              const r = await reportsApi<{ result: Record<string, unknown> }>("send-daily", { date });
              setToast(r.result.skipped ? String(r.result.skipped) : `Sent ${r.result.sent ?? 0} · already sent ${r.result.duplicates ?? 0} · failed ${r.result.failed ?? 0}`);
              await load();
            })}><Icon name="send" size={15} />{busy === "send" ? "Sending…" : "Send this report now"}</button>
        </div>
        {preview && <pre className="report-preview" aria-label={`Report preview for ${preview.date}`}>{preview.text}</pre>}
      </Card>

      <Card icon="bell" title="Alerts" sub="Instant private messages. Each event is sent once; switching an alert on never replays older events.">
        <div className="settings">
          {([["alert_purchase", "Successful purchases", "Product, amount and order number. No buyer details."],
            ["alert_fulfillment_failed", "Failed fulfillment", "A paid item or delivery email failed."],
            ["alert_payment_issue", "Payment issues", "Failed payments, refunds needing review, webhook errors."]] as const).map(([k, l, d]) => (
            <label className="switch" key={k}><input type="checkbox" checked={s[k]} disabled={!!busy}
              onChange={(e) => void save({ [k]: e.target.checked } as Partial<Settings>, e.target.checked ? live(`${l.toLowerCase()} alerts`) : undefined)} />
              <span><b>{l}</b><br /><span className="muted small">{d}</span></span></label>
          ))}
        </div>
        <p className="muted small">Alerts are checked every 5 minutes; nothing is sent until a linked recipient is added below. {s.alerts_since ? `Watching events since ${new Date(s.alerts_since).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.` : ""}</p>
      </Card>

      <Card icon="users" title="Recipients" sub="Only these owners get financial messages — and only while they are admins with Telegram linked in a private chat">
        {recips.length ? (
          <div className="table-scroll"><table>
            <thead><tr><th>Person</th><th>Telegram</th><th>Daily</th><th>Alerts</th><th>Active</th><th /></tr></thead>
            <tbody>{recips.map((r) => (
              <tr key={r.user_id}>
                <td>{r.label ?? r.email}<div className="muted small">{r.email}{!r.is_admin && <span className="badge bad">not an admin — gets nothing</span>}</div></td>
                <td>{r.telegram_linked ? <span className="badge">linked{r.telegram_username ? ` @${r.telegram_username}` : ""}</span> : <span className="badge warn">not linked</span>}</td>
                {(["receives_daily", "receives_alerts", "active"] as const).map((k) => (
                  <td key={k}><input type="checkbox" checked={r[k]} aria-label={`${k} for ${r.email}`} onChange={(e) => void run("r", async () => {
                    const { error } = await supabase.from("hq_report_recipients").update({ [k]: e.target.checked }).eq("user_id", r.user_id);
                    if (error) throw new Error(error.message);
                    await load();
                  })} /></td>
                ))}
                <td><button className="ghost" aria-label={`Remove ${r.email}`} onClick={() => void run("r", async () => {
                  if (!(await confirmDialog({ title: "Remove this recipient?", body: `${r.email} will stop getting reports and alerts.`, confirmLabel: "Remove", tone: "danger" }))) return;
                  const { error } = await supabase.from("hq_report_recipients").delete().eq("user_id", r.user_id);
                  if (error) throw new Error(error.message);
                  await load();
                })}><Icon name="trash" size={15} /></button></td>
              </tr>))}</tbody>
          </table></div>
        ) : <p className="muted">No recipients yet — nothing will be sent.</p>}
        <div className="actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <select defaultValue="" aria-label="Add an admin" onChange={(e) => {
            const id = e.target.value; e.target.value = "";
            if (id) void run("r", async () => {
              const { error } = await supabase.from("hq_report_recipients").insert({ user_id: id, label: id === me ? "Owner" : null });
              if (error) throw new Error(error.message);
              await load();
            });
          }}>
            <option value="">Add an admin…</option>
            {cands.filter((c) => !recips.some((r) => r.user_id === c.user_id)).map((c) => <option key={c.user_id} value={c.user_id}>{c.email}{c.telegram_linked ? "" : " (Telegram not linked)"}</option>)}
          </select>
          {!meRecipient?.telegram_linked && <button onClick={() => void run("link", async () => setLink(await reportsApi<{ code: string; botUsername: string | null }>("link-code")))}><Icon name="link" size={15} />Link my Telegram</button>}
        </div>
        {link && <p className="small">Open a <b>private</b> chat with {link.botUsername ? <b>@{link.botUsername}</b> : "the CreatorFlow bot"} and send <code>/link {link.code}</code>, then refresh.</p>}
      </Card>

      {issues && (
        <Card icon="warning" title="Operational issues" sub="Yesterday and today, live only — the same list the report uses">
          <ul className="issues">
            {Object.entries(issues).map(([k, n]) => <li key={k} className={n ? "tone-bad" : "muted"}>{ISSUE_LABELS[k] ?? k}: <b>{n}</b></li>)}
          </ul>
        </Card>
      )}

      <Card icon="history" title="Delivery history" sub="Every report, alert and test message, with its status" right={<button className="icon-btn" aria-label="Refresh" title="Refresh" onClick={() => void load()}><Icon name="refresh" size={16} /></button>}>
        {hist.length ? (
          <div className="table-scroll"><table>
            <thead><tr><th>When</th><th>What</th><th>To</th><th>Status</th><th>Attempts</th><th /></tr></thead>
            <tbody>{hist.map((h) => (
              <tr key={h.id}>
                <td>{ago(h.created_at)}<div className="muted small">{h.trigger}</div></td>
                <td>{h.kind === "daily" ? `Daily report · ${h.report_date}` : h.kind === "alert" ? `Alert · ${(h.alert_type ?? "").replace("_", " ")}` : "Test message"}
                  {h.body && <details className="small"><summary className="muted">Text</summary><pre className="report-preview">{h.body}</pre></details>}</td>
                <td className="small">{emailOf(h.recipient_user_id)}</td>
                <td><span className={`badge ${h.status === "failed" ? "bad" : h.status === "sent" ? "" : "warn"}`}>{h.status}</span>
                  {h.last_error && <div className="small tone-bad">{h.last_error}</div>}</td>
                <td className="num">{h.attempts}</td>
                <td>{h.status === "failed" && <button onClick={() => void run("retry", async () => {
                  const r = await reportsApi<{ result: { status: string; error?: string } }>("retry", { id: h.id });
                  setToast(r.result.status === "sent" ? "Delivered" : `Not sent: ${r.result.error ?? r.result.status}`);
                  await load();
                })} disabled={!!busy}>Retry</button>}</td>
              </tr>))}</tbody>
          </table></div>
        ) : <p className="muted">Nothing sent yet.</p>}
      </Card>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
