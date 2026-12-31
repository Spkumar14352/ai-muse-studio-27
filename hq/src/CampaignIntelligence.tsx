import { useEffect, useState } from "react";
import { PRODUCTS, type Profile } from "./marketing-profile";
import { buildCalendar, CHANNELS, estimateCost, istDate, ownerObservation, type Channel, type Evidence, type ResearchReport, validDate } from "./campaign-intelligence";

import { MarketingPilot } from "./MarketingPilot";
import { CreativeStudio } from "./CreativeStudio";
import { Icon } from "./icons";

type LoadReports = (signal: AbortSignal) => Promise<ResearchReport[]>;
const labels: Record<Channel, string> = { youtube_shorts: "YouTube Shorts", instagram_reels: "Instagram Reels", facebook_reels: "Facebook Reels" };
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
const field = { display: "grid", gap: 5 } as const;

/** Research, calendar and studio share one plan, so all three stay mounted and `screen` picks which is visible. */
export function CampaignIntelligence({ profile, kitId, revision, loadReports, screen }: { profile: Profile; kitId: string; revision: string; loadReports: LoadReports; screen: "campaigns" | "calendar" | "studio" }) {
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [researchBusy, setResearchBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [researchError, setResearchError] = useState("");
  const [reportId, setReportId] = useState("");
  const [observations, setObservations] = useState<Evidence[]>([]);
  const [platform, setPlatform] = useState<Evidence["platform"]>("instagram");
  const [url, setUrl] = useState("");
  const [date, setDate] = useState(istDate);
  const [note, setNote] = useState("");
  const [observationError, setObservationError] = useState("");
  const [start, setStart] = useState(istDate);
  const [channels, setChannels] = useState<Channel[]>([...CHANNELS]);
  const [cost, setCost] = useState("");
  const [budget, setBudget] = useState("");
  const [researchRequest, setResearchRequest] = useState(0);

  // Explicit action only; no external provider or billable generation is invoked.
  useEffect(() => {
    if (!researchRequest) return;
    const controller = new AbortController();
    setResearchBusy(true); setResearchError("");
    void loadReports(controller.signal).then(rows => {
      if (!controller.signal.aborted) { setReports(rows); setReportId(""); setLoaded(true); }
    }).catch((e: Error) => { if (!controller.signal.aborted) setResearchError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setResearchBusy(false); });
    return () => controller.abort();
  }, [researchRequest, loadReports]);

  const chosenReport = reports.find(r => r.id === reportId);
  const calendar = validDate(start) && start >= istDate() && channels.length ? buildCalendar(profile, start, channels) : [];
  const estimate = estimateCost(cost, budget, calendar.length);
  const addObservation = () => {
    const item = ownerObservation(platform, url, date, note, istDate());
    if (!item) { setObservationError("Enter a supported HTTPS video/post link, a valid past or current date, and your observation."); return; }
    if (observations.length >= 10 || observations.some(o => o.url === item.url)) { setObservationError("Maximum 10 distinct observations per plan."); return; }
    setObservations(o => [...o, item]); setObservationError(""); setUrl(""); setNote("");
  };
  const exportPlan = () => {
    if (!calendar.length) return;
    const plan = {
      version: 1, kind: "campaign_planning_draft", status: "not_approved", createdAt: new Date().toISOString(),
      timezone: "Asia/Kolkata", kitId, briefRevision: revision, brief: profile,
      research: chosenReport ?? null, ownerObservations: observations,
      calendar, estimate, estimateNote: "Operator-entered INR planning estimate only; excludes unentered fees and retries. No credit charge or provider quote.",
    };
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = objectUrl; a.download = profile.productKey + "-campaign-" + start + ".json"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  return <>
    <section className="card" hidden={screen !== "campaigns"}>
      <header><div><h2><Icon name="idea" size={16} />Campaign intelligence</h2><p className="muted small">{PRODUCTS[profile.productKey]} · draft proposals, not verified trends or publication approval.</p></div></header>
      <div className="controls">
        <button disabled={researchBusy} onClick={() => setResearchRequest(n => n + 1)}>{researchBusy ? "Loading…" : "Load saved research"}</button>
        <a href="https://creatorflowai.prodxstore.com/research" target="_blank" rel="noopener noreferrer">Open CreatorFlow Research</a>
      </div>
      <p className="muted small">Reuse your existing reports. The separate Research tool may use credits. No fresh platform query runs here. YouTube results, when available, are historical saved samples; Instagram has no live data connection here.</p>
      {researchError && <p role="alert" className="alert">{researchError}</p>}
      {loaded && !reports.length && <p>No saved reports found. You can still plan without trend evidence.</p>}
      {!!reports.length && <label style={field}>Saved report (choose one relevant to this product)
        <select value={reportId} onChange={e => setReportId(e.target.value)}>
          <option value="">No report selected</option>
          {reports.map(r => <option key={r.id} value={r.id}>{r.topic} · {r.createdAt.slice(0, 10)}</option>)}
        </select>
      </label>}
      {chosenReport && <div>
        <p><b>{chosenReport.topic}</b> · <span className="badge">{chosenReport.mode === "mixed" ? "Saved YouTube sample + AI estimates" : chosenReport.mode === "ai_estimate" ? "AI estimates only" : "Unverified report"}</span></p>
        {!chosenReport.evidence.length && <p className="muted small">No supported saved YouTube evidence.</p>}
        {chosenReport.evidence.map(e => <div key={e.url} style={{ marginBottom: 12, overflowWrap: "anywhere" }}>
          <a href={e.url} target="_blank" rel="noopener noreferrer">{e.title}</a>
          <div className="muted small">{e.observedAt} · {e.metric ?? "Metric unavailable"}</div>
          <div className="muted small">{e.note}</div>
        </div>)}
        {!!chosenReport.ideas.length && <><h3>AI-suggested hooks (unverified)</h3><ul>{chosenReport.ideas.map((h, i) => <li key={i}>{h}</li>)}</ul></>}
      </div>}
      <h3>Manual observations</h3>
      <div style={{ display: "grid", gap: 8 }}>
        <label style={field}>Platform<select value={platform} onChange={e => setPlatform(e.target.value as Evidence["platform"])}><option value="instagram">Instagram</option><option value="youtube">YouTube</option></select></label>
        <label style={field}>Source URL<input type="url" maxLength={500} value={url} onChange={e => setUrl(e.target.value)} /></label>
        <label style={field}>Observed date (IST)<input type="date" max={istDate()} value={date} onChange={e => setDate(e.target.value)} /></label>
        <label style={field}>What you observed<textarea maxLength={500} value={note} onChange={e => setNote(e.target.value)} rows={2} /></label>
        <button onClick={addObservation}><Icon name="add" size={15} />Add observation</button>
        {observationError && <p role="alert" className="tone-bad small">{observationError}</p>}
      </div>
      {observations.map(o => <div key={o.url} style={{ marginTop: 12, overflowWrap: "anywhere" }}>
        <span className="badge">Owner observation · unverified</span> <a href={o.url} target="_blank" rel="noopener noreferrer">{o.platform}</a>
        <p className="muted small">{o.observedAt} · {o.note}</p>
        <button onClick={() => setObservations(v => v.filter(e => e.url !== o.url))}>Remove</button>
      </div>)}
    </section>
    <section className="card" hidden={screen !== "calendar"}>
      <header><div><h2><Icon name="calendar" size={16} />30-day content calendar</h2><p className="muted small">One original 30-second reel concept per day, with proposed reuse across selected destinations. Dates in IST, no scheduled posts.</p></div></header>
      <div style={{ display: "grid", gap: 10 }}>
        <label style={field}>Start date (IST)<input type="date" min={istDate()} value={start} onChange={e => setStart(e.target.value)} /></label>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend>Proposed destinations</legend>
          {CHANNELS.map(c => <label key={c} style={{ display: "block" }}><input type="checkbox" checked={channels.includes(c)} onChange={e => setChannels(v => e.target.checked ? [...v, c] : v.filter(x => x !== c))} /> {labels[c]}</label>)}
        </fieldset>
      </div>
      {calendar.length ? <div style={{ overflowX: "auto", marginTop: 12 }}><table>
        <thead><tr><th>Date / stage</th><th>Theme / format</th><th>Opening hook proposal</th></tr></thead>
        <tbody>{calendar.map(item => <tr key={item.date}><td>{item.date}<div className="muted small">{item.phase}</div></td><td>{item.theme}<div className="muted small">{item.format}</div></td><td>{item.hook}</td></tr>)}</tbody>
      </table></div> : <p className="tone-bad small">Choose today or a future start date and at least one destination.</p>}
      <p className="muted small">CTA for each concept: {profile.cta}. Use only verified product facts, genuine owned visuals and the confirmed destination. Calendar ideas are templates, not a claim of current popularity; review research separately.</p>
    </section>
    <section className="card" hidden={screen !== "campaigns"}>
      <header><h2><Icon name="budget" size={16} />Production budget (INR)</h2></header>
      <div style={{ display: "grid", gap: 8 }}>
        <label style={field}>Your estimated cost per unique reel (₹)<input inputMode="decimal" placeholder="Enter cost" value={cost} onChange={e => setCost(e.target.value)} /></label>
        <label style={field}>Your monthly budget (₹)<input inputMode="decimal" placeholder="Enter budget" value={budget} onChange={e => setBudget(e.target.value)} /></label>
      </div>
      {estimate ? <p><b>{money(estimate.totalPaise)}</b> for {estimate.videos} unique reels · <span className="badge">{estimate.withinBudget ? "Within entered budget" : "Over entered budget"}</span></p> : <p className="muted small">Enter valid non-negative amounts with up to two decimals for an estimate.</p>}
      <p className="muted small">Manual planning estimate, not provider pricing or a charge; include expected assets, voice, render and any contingency in your input. Reposting one reel does not multiply this estimate.</p>
      <button className="primary" disabled={!calendar.length} onClick={exportPlan}><Icon name="download" size={15} />Export draft plan (.json)</button>
      <p className="muted small">The calendar and observations are session-only until exported. Nothing is queued, approved or published.</p>
    </section>
    {calendar.length > 0 && <div hidden={screen !== "campaigns"}><MarketingPilot key={kitId + ":" + revision + ":" + start + ":" + channels.join(",")} profile={profile} kitId={kitId} revision={revision} start={start} channels={channels} /></div>}
    {calendar.length > 0 ? <div hidden={screen !== "studio"}><CreativeStudio key={kitId + ":" + revision} profile={profile} calendar={calendar} kitId={kitId} revision={revision} /></div>
      : <section className="card" hidden={screen !== "studio"}><p className="muted">Choose a start date and at least one destination in the content calendar first.</p></section>}
  </>;
}
