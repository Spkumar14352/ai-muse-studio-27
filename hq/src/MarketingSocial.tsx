import { useEffect, useState } from "react";
import { Icon, PlatformIcon, type IconName } from "./icons";

type Platform = "youtube" | "instagram" | "facebook";
type Account = { id: string; platform: Platform; label: string; expiresAt: string | null; status: string; missing: string[]; scopeRecorded: boolean };
type Verification = { status: string; message: string; missing: string[] };
type Snapshot = { providers: { platform: Platform; configured: boolean }[]; accounts: Account[] };
type Api = <T>(body: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;
const NAMES: Record<Platform, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };
const STATUS: Record<string, [tone: string, icon: IconName, text: string]> = {
  verified: ["good", "check", "Read-only checks passed"],
  "identity-verified": ["good", "check", "Identity verified"],
  reconnect: ["warn", "warning", "Reconnect required"],
  unverified: ["", "clock", "Not verified"],
};
const MANAGE = "https://creatorflowai.prodxstore.com/connections";

export function MarketingSocial({ api }: { api: Api }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [results, setResults] = useState<Record<string, Verification>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setData(null); setResults({}); setError("");
    void api<Snapshot>({ action: "social-list" }, ctrl.signal)
      .then(r => { if (!ctrl.signal.aborted) setData(r); })
      .catch(e => { if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "Account list unavailable"); });
    return () => ctrl.abort();
  }, [api, reload]);
  async function verify(id: string) {
    setBusy(id); setError(""); setResults(prev => { const next = { ...prev }; delete next[id]; return next; });
    try {
      const r = await api<{ verification: Verification }>({ action: "social-verify", id });
      setResults(prev => ({ ...prev, [id]: r.verification }));
    } catch (e) { setError(e instanceof Error ? e.message : "Verification failed"); }
    finally { setBusy(""); }
  }
  return <section className="card">
    <header><div><h2><Icon name="plug" size={16} />Social accounts</h2><p className="muted small">Connect and manage destinations in CreatorFlow AI. Verification is read-only; nothing is posted or scheduled.</p></div>
      <button disabled={!!busy} onClick={() => setReload(n => n + 1)}><Icon name="refresh" size={15} />Refresh</button></header>
    {error && <p role="alert" className="alert">{error}</p>}
    {!data && !error && <p className="muted">Loading account status…</p>}
    <p className="with-icon social-manage"><a className="btn" href={MANAGE} target="_blank" rel="noopener noreferrer"><Icon name="plug" size={15} />Manage connections in CreatorFlow AI<Icon name="external" size={14} /></a>
      <span className="muted small">Use the same signed-in account in CreatorFlow and HQ. After connecting, return here and refresh.</span></p>
    {data?.providers.map(p => {
      const accounts = data.accounts.filter(a => a.platform === p.platform);
      return <div key={p.platform} className="platform">
        <span className="platform-mark"><PlatformIcon of={p.platform} size={20} /></span>
        <div className="platform-body">
          <h3>{NAMES[p.platform]} <span className={`badge ${p.configured ? "good" : "warn"}`}><Icon name={p.configured ? "check" : "settings"} size={12} />{p.configured ? "Provider configured" : "Setup required"}</span></h3>
          {p.platform === "instagram" && <p className="muted small">Professional Instagram account linked to a Facebook Page (Facebook Login).</p>}
          {accounts.length === 0 && <p>No account connected. {p.configured ? "Connect using CreatorFlow." : "Configure the OAuth provider in CreatorFlow admin settings."}</p>}
          {accounts.map(a => {
            const verification = results[a.id];
            const status = verification?.status ?? a.status;
            const [tone, icon, text] = STATUS[status] ?? STATUS.unverified;
            return <div key={a.id} className="platform-account">
              <strong>{a.label}</strong> <span className={`badge ${tone}`}><Icon name={icon} size={12} />{text}</span>
              <p className="muted small">{a.expiresAt ? "Token expiry: " + new Date(a.expiresAt).toLocaleString() : "Token expiry not recorded"} · {a.scopeRecorded ? "Grant recorded at consent" : "Grant not confirmed at consent"}</p>
              {a.missing.length > 0 && !verification && <p className="small">Missing recorded scopes: {a.missing.join(", ")}</p>}
              {verification && <p role="status" className="small">{verification.message}{verification.missing.length > 0 ? " Missing: " + verification.missing.join(", ") : ""}</p>}
              <div className="controls">
                <button disabled={!!busy || !p.configured} onClick={() => void verify(a.id)}><Icon name="verify" size={15} />{busy === a.id ? "Verifying…" : "Verify account"}</button>
                <a className="btn" href={MANAGE} target="_blank" rel="noopener noreferrer"><Icon name="plug" size={15} />Reconnect / disconnect</a>
              </div>
            </div>;
          })}
        </div>
      </div>;
    })}
    <p className="muted small">Verification is a point-in-time check, not approval to publish. Actual publishing and destination binding are separate phases.</p>
  </section>;
}
