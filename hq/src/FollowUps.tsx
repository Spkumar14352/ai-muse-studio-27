// People worth contacting, with the message already written. Buttons open WhatsApp or the mail app; HQ sends nothing.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Metrics } from "./types";
import { supabase } from "./supabase";
import { ago, count, rupees } from "./format";
import { KIND_LABEL, mailLink, message, storeFollowUps, waNumber, whatsappLink, type FollowKind, type Person } from "./follow-up";
import { LeadsCard } from "./Leads";
import { Icon } from "./icons";
import { Card } from "./ui";

const DONE_KEY = "hq-followed-up";
type Done = Record<string, string>;
const readDone = (): Done => { try { return JSON.parse(localStorage.getItem(DONE_KEY) ?? "{}") as Done; } catch { return {}; } };
const GROUPS: Array<[string, string, FollowKind[]]> = [
  ["all", "All", []], ["checkout", "Checkouts", ["checkout", "balance", "app_checkout"]], ["credits", "Low credits", ["low_credits"]], ["renewal", "Renewals", ["renewal"]], ["lead", "New leads", ["lead"]],
];
const ORDER: FollowKind[] = ["balance", "checkout", "app_checkout", "renewal", "low_credits", "lead"];
const TONE: Partial<Record<FollowKind, string>> = { balance: "warn", checkout: "warn", app_checkout: "warn", renewal: "bad", low_credits: "good" };

export function FollowUps({ m, days, refreshed }: { m: Metrics | null; days: number; refreshed: number }) {
  const [store, setStore] = useState<Person[] | null>(null);
  const [leads, setLeads] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState("all");
  const [hideDone, setHideDone] = useState(false);
  const [done, setDone] = useState<Done>(readDone);
  const [preview, setPreview] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!refreshed) return;
    let alive = true;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    setError(null);
    void Promise.all([
      // Paid orders are read too: someone who paid later must not be chased. Balances have no age limit.
      supabase.from("pxs_orders").select("id,product_id,product_name,customer_name,email,phone,total_paise,paid_paise,status,created_at,payment_env")
        .or(`created_at.gte.${since},status.eq.partially_paid`).order("created_at", { ascending: false }).limit(1000),
      supabase.from("pxs_products").select("id,slug,external_checkout_url"),
      supabase.from("landing_leads").select("id,email,name,whatsapp,created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    ]).then(([o, p, l]) => {
      if (!alive) return;
      const failed = o.error ?? p.error ?? l.error;
      if (failed) setError(failed.message);
      setStore(storeFollowUps((o.data ?? []) as Parameters<typeof storeFollowUps>[0], (p.data ?? []) as Parameters<typeof storeFollowUps>[1], days));
      setLeads(((l.data ?? []) as Array<{ id: string; email: string; name: string | null; whatsapp: string | null; created_at: string }>).map((x) => (
        { key: `lead:${x.id}`, kind: "lead", name: x.name, email: x.email, phone: x.whatsapp, about: "50 faceless video ideas", detail: "Asked for the ideas list", at: x.created_at, amount: null, link: null })));
    });
    return () => { alive = false; };
  }, [days, refreshed]);

  const people = useMemo<Person[]>(() => {
    const app: Person[] = m ? [
      ...m.payments_health.stuck.filter((s) => s.email).map((s): Person => ({ key: `app:${s.email}:${s.created_at}`, kind: "app_checkout", name: null, email: s.email, phone: null, about: s.pack_id ?? "CreatorFlow AI", detail: "Opened Razorpay, didn't pay", at: s.created_at, amount: s.inr, link: null })),
      ...m.churn_risk.map((c): Person => ({ key: `renewal:${c.email}`, kind: "renewal", name: null, email: c.email, phone: null, about: c.plan_name ?? "your plan", detail: c.reason, at: c.renews_at ?? c.expires_at ?? m.generated_at, amount: null, link: null })),
      ...m.hot_leads.map((h): Person => ({ key: `credits:${h.email}`, kind: "low_credits", name: null, email: h.email, phone: null, about: "CreatorFlow AI", detail: `${count(h.credits)} credits left${h.paid_total ? `, paid ${rupees(h.paid_total)} so far` : ""}`, at: h.last_active, amount: null, link: null })),
    ] : [];
    return [...(store ?? []), ...app, ...(leads ?? [])].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.at.localeCompare(a.at));
  }, [m, store, leads]);

  const mark = useCallback((key: string, on: boolean) => setDone((d) => {
    const next = { ...d };
    if (on) next[key] = new Date().toISOString(); else delete next[key];
    try { localStorage.setItem(DONE_KEY, JSON.stringify(next)); } catch { /* kept for this visit only */ }
    return next;
  }), []);
  const kinds = GROUPS.find(([k]) => k === group)![2];
  const inGroup = (ks: FollowKind[]) => people.filter((p) => !ks.length || ks.includes(p.kind));
  const rows = inGroup(kinds).filter((p) => !hideDone || !done[p.key]);
  const open = people.filter((p) => p.amount && !done[p.key]).reduce((s, p) => s + p.amount!, 0);

  return (
    <main className="grid">
      {error && <div className="alert">Some people couldn't be loaded: {error}</div>}
      <Card icon="whatsapp" title="Follow-ups" sub={<>Opens WhatsApp or your mail app with the message ready. Nothing is sent until you press send there.</>}
        right={open > 0 ? <span className="muted">Still open <b className="ink">{rupees(open)}</b></span> : undefined}>
        <div className="controls follow-tools">
          <div className="seg" role="group" aria-label="Show">
            {GROUPS.map(([k, label, ks]) => <button key={k} className={group === k ? "on" : ""} aria-pressed={group === k} onClick={() => setGroup(k)}>{label} <span className="muted">{inGroup(ks).length}</span></button>)}
          </div>
          <label className="check"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />Hide followed up</label>
        </div>
        {!store ? <div className="skel chart" /> : !rows.length ? <div className="empty"><Icon name="check" size={22} /><b>Nobody to follow up with here</b></div> : (
          <ul className="people">{rows.map((p) => {
            const wa = whatsappLink(p), mail = mailLink(p), at = done[p.key], msg = preview === p.key ? message(p) : null;
            return (
              <li key={p.key} className={at ? "done" : ""}>
                <div className="person">
                  <div><b>{p.name || p.email || p.phone}</b> <span className={`badge ${TONE[p.kind] ?? ""}`}>{KIND_LABEL[p.kind]}</span>
                    <div className="muted small">{[p.name ? p.email : null, waNumber(p.phone) ? p.phone : null].filter(Boolean).join(" · ")}</div></div>
                  <div className="small">{p.kind === "checkout" || p.kind === "balance" ? p.about : p.detail}<div className="muted">{p.kind === "renewal" ? `Renews ${new Date(p.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ago(p.at)}{p.amount ? ` · ${rupees(p.amount)}` : ""}</div></div>
                  <div className="controls">
                    {at ? <><span className="muted small">Followed up {ago(at)}</span><button className="ghost" onClick={() => mark(p.key, false)}>Undo</button></> : <>
                      {wa && <a className="btn whatsapp" href={wa} target="_blank" rel="noopener noreferrer" onClick={() => mark(p.key, true)}><Icon name="whatsapp" size={15} />WhatsApp</a>}
                      {mail && <a className="btn" href={mail} onClick={() => mark(p.key, true)}><Icon name="mail" size={15} />Email</a>}
                      <button className="ghost" aria-expanded={!!msg} onClick={() => { setPreview(msg ? null : p.key); setCopied(false); }}>{msg ? "Hide" : "Preview"}</button></>}
                  </div>
                </div>
                {msg && <div className="preview"><b className="small">{msg.subject}</b><p>{msg.text}</p>
                  <button onClick={() => void navigator.clipboard.writeText(msg.text).then(() => setCopied(true), () => setCopied(false))}><Icon name={copied ? "check" : "copy"} size={14} />{copied ? "Copied" : "Copy message"}</button></div>}
              </li>
            );
          })}</ul>
        )}
      </Card>
      <LeadsCard days={days} />
    </main>
  );
}
