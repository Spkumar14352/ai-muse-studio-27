import { useState } from "react";
import { socialState, type Account, type Platform, type Social } from "./ops";
import { Icon, type IconName } from "./icons";
import { Mark, Status, type Tone } from "./ui";

type Verification = { status: string; message: string; missing: string[] };
type Api = <T>(body: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;
const APP = "https://creatorflowai.prodxstore.com";
const PLATFORMS: Record<Platform, { name: string; kind: string; color: string }> = {
  youtube: { name: "YouTube", kind: "Channel", color: "#e60023" },
  instagram: { name: "Instagram", kind: "Professional account linked to a Facebook Page", color: "#c13584" },
  facebook: { name: "Facebook", kind: "Business page", color: "#1877f2" },
};
const CHECKED: Record<string, [Tone, string]> = {
  verified: ["good", "Verified now"], "identity-verified": ["good", "Channel verified now"], reconnect: ["warn", "Reconnect"], unknown: ["idle", "Couldn't check"],
};

function accountText(a: Account): string {
  if (a.status === "reconnect") return "Authorization needs renewal.";
  if (a.status === "renewable") return "Access renews automatically.";
  return a.expiresAt ? `Access valid until ${new Date(a.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.` : "Connected.";
}

export function MarketingSocial({ api, social, reload, compact }: { api: Api; social: Social | null | undefined; reload: () => void; compact?: boolean }) {
  const [results, setResults] = useState<Record<string, Verification>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  async function verify(id: string) {
    setBusy(id); setError(""); setResults(prev => { const next = { ...prev }; delete next[id]; return next; });
    try {
      const r = await api<{ verification: Verification }>({ action: "social-verify", id });
      setResults(prev => ({ ...prev, [id]: r.verification }));
    } catch (e) { setError(e instanceof Error ? e.message : "Verification failed"); }
    finally { setBusy(""); }
  }
  return <section className="card">
    <header><div><h2><Icon name="plug" size={16} />Social connections</h2><p className="muted small">Accounts are connected in CreatorFlow AI, with the same sign-in as HQ. Come back and refresh afterwards.</p></div>
      <button disabled={!!busy} onClick={() => { setResults({}); setError(""); reload(); }}><Icon name="refresh" size={15} />Refresh</button></header>
    {error && <p role="alert" className="alert">{error}</p>}
    {social === undefined && <div className="skel chart" />}
    {social === null && <p role="alert" className="alert">The account list couldn't be loaded. Connections are unknown, not disconnected.</p>}
    {social && <div className="socials">{social.providers.map(p => {
      const meta = PLATFORMS[p.platform];
      const accounts = social.accounts.filter(a => a.platform === p.platform);
      const state = socialState(p, social.accounts);
      const [href, label, icon]: [string, string, IconName] = !p.configured ? [`${APP}/admin/integrations`, `Configure ${meta.name}`, "settings"]
        : !accounts.length ? [`${APP}/connections`, `Connect ${meta.name}`, "plug"]
        : [`${APP}/connections`, state.status === "Reconnect" ? "Reconnect account" : "Manage account", "plug"];
      return <div key={p.platform} className="social">
        <div className="social-head"><Mark icon={p.platform} color={meta.color} /><div><b>{meta.name}</b><div className="muted small">{accounts.map(a => a.label).join(", ") || meta.kind}</div></div><Status tone={state.tone}>{state.status}</Status></div>
        {!accounts.length && <p className="muted small">{p.configured ? "The app is set up. Connect an account to publish." : "Add this platform's app ID and secret in CreatorFlow admin first."}</p>}
        {accounts.map(a => {
          const v = results[a.id];
          const [tone, text] = v ? CHECKED[v.status] ?? CHECKED.unknown : [null, null] as const;
          return <div key={a.id} className="small">
            {accounts.length > 1 && <b>{a.label}</b>}
            <p>{accountText(a)}</p>
            {!compact && a.status !== "reconnect" && !a.scopeRecorded && <p className="muted">Its permissions weren't recorded when it was connected. Reconnect once before publishing from HQ.</p>}
            {!compact && a.missing.length > 0 && a.scopeRecorded && <p className="muted">Missing permissions: {a.missing.join(", ")}</p>}
            {v && <p role="status">{tone && <Status tone={tone}>{text}</Status>} {v.message}{v.missing.length > 0 ? ` Missing: ${v.missing.join(", ")}` : ""}</p>}
            {!compact && a.status !== "reconnect" && <button disabled={!!busy || !p.configured} onClick={() => void verify(a.id)}><Icon name="verify" size={15} />{busy === a.id ? "Verifying…" : "Verify account"}</button>}
          </div>;
        })}
        <a className="btn wide-btn" href={href} target="_blank" rel="noopener noreferrer"><Icon name={icon} size={15} />{label}<Icon name="external" size={14} /></a>
      </div>;
    })}</div>}
    {!compact && <p className="muted small">Verify only reads your account. It never posts, and it isn't approval to publish.</p>}
  </section>;
}
