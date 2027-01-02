import { MarketingOperations } from "./MarketingOperations";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { marketingApi, type Ops } from "./ops";
import type { Metrics } from "./types";
import { Growth } from "./Dashboard";
import { MarketingCommand } from "./MarketingCommand";
import { PRODUCTS, RELEASES, GOALS, template, parseProfile, matchingProduct, reviewIssues, type Catalog, type Profile, type ProductKey } from "./marketing-profile";

import { MarketingAnalytics } from "./MarketingAnalytics";
import { MarketingSchedule } from "./MarketingSchedule";
import { MarketingSocial } from "./MarketingSocial";
import { MarketingApproval } from "./MarketingApproval";
import { MarketingRenderHistory } from "./MarketingRender";
import { CampaignIntelligence } from "./CampaignIntelligence";
import type { ResearchReport } from "./campaign-intelligence";
import { Icon } from "./icons";

const api = marketingApi;

export type MarketingPage = "command" | "campaigns" | "studio" | "reels" | "approvals" | "calendar" | "queue" | "social" | "marketing" | "conversions";
const PLAN: MarketingPage[] = ["campaigns", "calendar", "studio"];

/** Mounts on first visit, then stays mounted and hidden, so drafts and loaded lists survive moving around HQ. */
function Pane({ show, children }: { show: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState(show);
  useEffect(() => { if (show) setSeen(true); }, [show]);
  return seen || show ? <div className="grid" hidden={!show}>{children}</div> : null;
}

export function Marketing({ page, scope, ops, reloadOps, metrics, go }: { page: MarketingPage | null; scope: "all" | ProductKey; ops: Ops; reloadOps: () => void; metrics: Metrics | null; go: (path: string) => void }) {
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
    setDraft(catalog?.kits.find(k => k.id === id)?.profile ?? template(scope === "all" ? "creatorflow" : scope));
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
  // Follow the product selector, unless that would throw away an unsaved brief.
  useEffect(() => {
    if (!catalog || scope === "all" || dirty || kit?.profile?.productKey === scope) return;
    const match = catalog.kits.find(k => k.profile?.productKey === scope);
    if (match) selectKit(match.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, catalog]);
  const planning = page !== null && PLAN.includes(page);
  const scopeMatches = scope === "all" || (kit && draft.productKey === scope && (!kit.profile || kit.profile.productKey === scope));
  const screen = page === "calendar" || page === "studio" ? page : "campaigns";
  return <main className="grid" hidden={page === null}>
    <Pane show={page === "command"}><MarketingCommand ops={ops} catalog={catalog} go={go} /><MarketingSocial api={api} social={ops.social} reload={reloadOps} compact /></Pane>
    <Pane show={planning}>
    <section className="card">
      <header><div><h2><Icon name="brief" size={16} />Product and brand kit</h2><p className="muted small">The brief, calendar and creative studio all work on the kit you choose here. Nothing is generated or published from this step.</p></div>
        <button disabled={busy} onClick={() => { if (!dirty || window.confirm("Discard unsaved draft changes?")) setReload(n => n + 1); }}><Icon name="refresh" size={15} />Reload</button></header>
      {error && <p role="alert" className="alert">{error}</p>}
      {!catalog && !error && <p className="muted">Loading products and brand kits…</p>}
      {catalog && <>
        {catalog.kits.length === 0 ? <p>Create a dedicated Brand Kit in CreatorFlow AI for each product, then reload.</p> :
          <label style={field}>Brand Kit
            <select disabled={busy} value={kitId} onChange={e => { if (!dirty || window.confirm("Discard unsaved draft changes?")) selectKit(e.target.value); }}>
              <option value="">Select an owned Brand Kit</option>
              {catalog.kits.filter(k=>scope==="all" || !k.profile || k.profile.productKey===scope || k.id===kitId).map(k => <option key={k.id} value={k.id}>{k.name}{k.profile ? " · " + PRODUCTS[k.profile.productKey] : " · unassigned"}</option>)}
            </select>
          </label>}
        {kit && <p className="muted small">Brand: {kit.name} · {kit.primary_color ?? "No primary color"} / {kit.secondary_color ?? "No secondary color"} · {kit.referenceCount} kit references (ownership and usage rights to be reviewed before generation).</p>}
      </>}
    </section>
    {catalog && kit && !scopeMatches && <p className="alert" role="status">This kit belongs to another product. Choose a matching or unassigned kit; your unsaved draft is preserved until you explicitly change kits.</p>}
    {catalog && kit && scopeMatches && <>
      <section className="card" hidden={screen !== "campaigns"}>
        <header><h2><Icon name="brief" size={16} />Product brief</h2><span className="badge">{dirty ? "Unsaved draft" : "Saved draft"}</span></header>
        <fieldset disabled={busy} style={{ display: "grid", gap: 12, border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <label style={field}>Product
            <select value={draft.productKey} disabled={!!kit.profile} onChange={e => { if (window.confirm("Reset this unsaved brief for another product?")) { setDraft(template(e.target.value as ProductKey)); setNotice(""); } }}>
              {Object.entries(PRODUCTS).filter(([id])=>scope==="all" || id===scope).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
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
      <section className="card" hidden={screen !== "campaigns"}>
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
        ? <CampaignIntelligence key={kit.id + ":" + kit.updated_at} profile={kit.profile} kitId={kit.id} revision={kit.updated_at} loadReports={loadReports} screen={screen} />
        : <section className="card"><div className="empty"><Icon name="brief" size={22} /><b>Finish the product brief first</b><span className="muted">The calendar and creative studio are built from a saved, complete brief.</span>{screen !== "campaigns" && <button onClick={() => go("/marketing/campaigns")}>Open the brief</button>}</div></section>}
    </>}
    </Pane>
    <Pane show={page === "reels"}><MarketingRenderHistory /></Pane>
    <Pane show={page === "approvals"}><MarketingApproval /></Pane>
    <Pane show={page === "queue"}><MarketingSchedule api={api} /></Pane>
    <Pane show={page === "social"}><MarketingSocial api={api} social={ops.social} reload={reloadOps} /></Pane>
    <Pane show={page === "marketing"}><MarketingAnalytics api={api} scope={scope} /></Pane>
    <Pane show={page === "conversions"}>{metrics && <Growth m={metrics} />}<MarketingOperations api={api} catalog={catalog} /></Pane>
  </main>;
}

