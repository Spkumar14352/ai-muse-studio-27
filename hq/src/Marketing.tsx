import { MarketingOperations } from "./MarketingOperations";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { PRODUCTS, RELEASES, GOALS, template, parseProfile, matchingProduct, reviewIssues, type Catalog, type Profile, type ProductKey } from "./marketing-profile";

import { MarketingReadiness } from "./MarketingReadiness";
import { MarketingAnalytics } from "./MarketingAnalytics";
import { MarketingSchedule } from "./MarketingSchedule";
import { MarketingSocial } from "./MarketingSocial";
import { MarketingApproval } from "./MarketingApproval";
import { MarketingRenderHistory } from "./MarketingRender";
import { CampaignIntelligence } from "./CampaignIntelligence";
import type { ResearchReport } from "./campaign-intelligence";
import { Icon } from "./icons";

const API = ((import.meta.env.VITE_CF_API_URL as string | undefined) ?? "https://creatorflowai.prodxstore.com").replace(/\/+$/, "");
async function api<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in again.");
  const res = await fetch(API + "/api/hq/marketing", {
    method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({})) as T & { ok?: boolean; error?: string };
  if (!res.ok || !result.ok) throw new Error(result.error ?? "Marketing request failed (" + res.status + ")");
  return result;
}

const STEPS = [["plan", "Plan", "brief"], ["review", "Review", "approve"], ["publish", "Publish", "send"], ["results", "Results", "analytics"], ["setup", "Setup check", "settings"]] as const;
type Step = (typeof STEPS)[number][0];

export function Marketing() {
  const [step, setStep] = useState<Step>("plan");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [kitId, setKitId] = useState("");
  const [draft, setDraft] = useState<Profile>(template("creatorflow"));
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setCatalog(null); setKitId(""); setError(""); setNotice("");
    void api<Catalog>({ action: "list" }, controller.signal).then(c => {
      if (!controller.signal.aborted) setCatalog(c);
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [reload]);
  const kit = catalog?.kits.find(k => k.id === kitId);
  const revision = kit?.updated_at;
  const loadReports = useCallback(async (signal: AbortSignal) => {
    const result = await api<{ reports: ResearchReport[] }>({ action: "research", kitId, revision }, signal);
    return result.reports;
  }, [kitId, revision]);
  const selectKit = (id: string) => {
    setKitId(id); setNotice(""); setError("");
    setDraft(catalog?.kits.find(k => k.id === id)?.profile ?? template("creatorflow"));
  };
  const change = (patch: Partial<Profile>) => { setDraft(d => ({ ...d, ...patch })); setNotice(""); };
  const issues = catalog ? reviewIssues(draft, catalog) : [];
  const parsed = parseProfile(draft);
  const dirty = !!kit && JSON.stringify(parsed) !== JSON.stringify(kit.profile);
  const save = async () => {
    if (!catalog || !kit || !parsed || matchingProduct(parsed, catalog) || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await api<{ revision: string; profile: Profile }>({ action: "save", kitId, revision: kit.updated_at, profile: parsed });
      setCatalog(c => c && ({ ...c, kits: c.kits.map(k => k.id === kitId ? { ...k, updated_at: saved.revision, profile: saved.profile } : k) }));
      setDraft(saved.profile); setNotice("Draft saved. Nothing has been generated or published.");
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
    finally { setBusy(false); }
  };
  const field = { display: "grid", gap: 5 };
  // Every step stays mounted (hidden, not removed) so an unsaved brief survives switching steps.
  return <main className="grid">
    <nav className="subtabs" aria-label="Marketing steps">
      {STEPS.map(([k, label, icon]) => <button key={k} className={step === k ? "on" : ""} aria-pressed={step === k} onClick={() => setStep(k)}><Icon name={icon} size={15} />{label}</button>)}
    </nav>
    <div className="grid" hidden={step !== "setup"}><MarketingReadiness api={api} /></div>
    <div className="grid" hidden={step !== "plan"}>
    <section className="card">
      <header><div><h2><Icon name="marketing" size={16} />Marketing workspace</h2><p className="muted small">Prepare product-specific briefs using your existing Brand Kits. Plan campaigns without generation or publishing.</p></div>
        <button disabled={busy} onClick={() => { if (!dirty || window.confirm("Discard unsaved draft changes?")) setReload(n => n + 1); }}><Icon name="refresh" size={15} />Reload</button></header>
      {error && <p role="alert" className="alert">{error}</p>}
      {!catalog && !error && <p className="muted">Loading products and brand kits…</p>}
      {catalog && <>
        {catalog.kits.length === 0 ? <p>Create a dedicated Brand Kit in CreatorFlow AI for each product, then reload.</p> :
          <label style={field}>Brand Kit
            <select disabled={busy} value={kitId} onChange={e => { if (!dirty || window.confirm("Discard unsaved draft changes?")) selectKit(e.target.value); }}>
              <option value="">Select an owned Brand Kit</option>
              {catalog.kits.map(k => <option key={k.id} value={k.id}>{k.name}{k.profile ? " · " + PRODUCTS[k.profile.productKey] : " · unassigned"}</option>)}
            </select>
          </label>}
        {kit && <p className="muted small">Brand: {kit.name} · {kit.primary_color ?? "No primary color"} / {kit.secondary_color ?? "No secondary color"} · {kit.referenceCount} kit references (ownership and usage rights to be reviewed before generation).</p>}
      </>}
    </section>
    {catalog && kit && <>
      <section className="card">
        <header><h2><Icon name="brief" size={16} />Product brief</h2><span className="badge">{dirty ? "Unsaved draft" : "Saved draft"}</span></header>
        <fieldset disabled={busy} style={{ display: "grid", gap: 12, border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <label style={field}>Product
            <select value={draft.productKey} disabled={!!kit.profile} onChange={e => { if (window.confirm("Reset this unsaved brief for another product?")) { setDraft(template(e.target.value as ProductKey)); setNotice(""); } }}>
              {Object.entries(PRODUCTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label style={field}>Business
            <select value={draft.businessId} onChange={e => change({ businessId: e.target.value, storeProductId: null })}>
              <option value="">Select active business</option>
              {catalog.businesses.map(b => <option key={b.id} value={b.id} disabled={b.status !== "active"}>{b.name} ({b.status})</option>)}
            </select>
          </label>
          <label style={field}>Store product (where applicable)
            <select value={draft.storeProductId ?? ""} onChange={e => change({ storeProductId: e.target.value || null })}>
              <option value="">No Store product</option>
              {catalog.products.filter(p => p.businessId === draft.businessId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label style={field}>Confirmed release status
            <select value={draft.release} onChange={e => change({ release: e.target.value as Profile["release"] })}>{RELEASES.map(v => <option key={v}>{v}</option>)}</select>
          </label>
          <label style={field}>Campaign goal
            <select value={draft.goal} onChange={e => change({ goal: e.target.value as Profile["goal"] })}>{GOALS.map(v => <option key={v}>{v}</option>)}</select>
          </label>
          <label style={field}>Language
            <select value={draft.language} onChange={e => change({ language: e.target.value as Profile["language"] })}><option value="en">English</option><option value="te">Telugu</option></select>
          </label>
          <label style={field}>Audience<input maxLength={500} value={draft.audience} onChange={e => change({ audience: e.target.value })} /></label>
          <label style={field}>Verified product facts<textarea rows={5} maxLength={4000} value={draft.facts} onChange={e => change({ facts: e.target.value })} /></label>
          <label style={field}>CTA<input maxLength={120} value={draft.cta} onChange={e => change({ cta: e.target.value })} /></label>
          <label style={field}>Destination (HTTPS)<input maxLength={1000} type="url" value={draft.destination} onChange={e => change({ destination: e.target.value })} /></label>
          <button className="primary" disabled={!dirty || !parsed || !!matchingProduct(draft, catalog)} onClick={() => void save()}><Icon name="save" size={15} />{busy ? "Saving…" : "Save draft"}</button>
          {!parsed && <p className="tone-bad small">Check field lengths and destination URL.</p>}
        </fieldset>
        {notice && <p role="status">{notice}</p>}
      </section>
      <section className="card">
        <header><h2><Icon name="preview" size={16} />Brief preview</h2><span className="badge">{issues.length || dirty ? "Not ready" : "Ready for review"}</span></header>
        <p><b>{PRODUCTS[draft.productKey]}</b> · {kit.name}</p>
        <p>{draft.language === "te" ? "Telugu" : "English"} · {draft.release} · {draft.goal}</p>
        <p>Audience: {draft.audience || "Not entered"}</p>
        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{draft.facts || "Product facts not entered"}</p>
        <p style={{ overflowWrap: "anywhere" }}>{draft.cta || "CTA missing"} · {draft.destination || "Destination missing"}</p>
        {!!issues.length && <ul>{issues.map(i => <li key={i}>{i}</li>)}</ul>}
        {dirty && <p className="muted small">Save changes before review.</p>}
        <p className="muted small">This is a draft checklist, not approval to publish. Verify the facts, media and destination independently.</p>
      </section>
      {kit.profile && !dirty && !issues.length
        ? <CampaignIntelligence key={kit.id + ":" + kit.updated_at} profile={kit.profile} kitId={kit.id} revision={kit.updated_at} loadReports={loadReports} />
        : <section className="card"><h2><Icon name="idea" size={16} />Campaign intelligence</h2><p className="muted small">Complete and save the product brief to unlock research and calendar planning.</p></section>}
    </>}
    </div>
    <div className="grid" hidden={step !== "review"}><MarketingApproval /><MarketingRenderHistory /></div>
    <div className="grid" hidden={step !== "publish"}><MarketingSchedule api={api} /><MarketingSocial api={api} /></div>
    <div className="grid" hidden={step !== "results"}><MarketingAnalytics api={api} /><MarketingOperations api={api} catalog={catalog} /></div>
  </main>;
}



