import { useState } from "react";
import { PRODUCTS, type Profile } from "./marketing-profile";
import { buildPilot, PILOT_PRIORITY } from "./marketing-pilot";
import type { Channel } from "./campaign-intelligence";
import { Icon } from "./icons";

export function MarketingPilot({ profile, kitId, revision, start, channels }: { profile: Profile; kitId: string; revision: string; start: string; channels: Channel[] }) {
  const [confirmed, setConfirmed] = useState(false);
  const [selected, setSelected] = useState(0);
  let pilot: ReturnType<typeof buildPilot> | null = null;
  let error = "";
  try { pilot = buildPilot(profile, kitId, revision, start, channels); }
  catch (e) { error = e instanceof Error ? e.message : "Pilot cannot be prepared"; }
  const priority = PILOT_PRIORITY.find(p => p.product === profile.productKey);
  const draft = pilot?.drafts[selected];
  function download() {
    if (!pilot || !confirmed) return;
    const blob = new Blob([JSON.stringify({...pilot, operatorAttestedBriefReview: true}, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = profile.productKey + "-pilot-" + start + ".json"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="card">
    <header><div><h2><Icon name="pilot" size={16} />Campaign pilot</h2><p className="muted small">{PRODUCTS[profile.productKey]} · three original reel drafts, no paid generation or publishing.</p></div><span className="badge">Dry run</span></header>
    <p>{priority?.objective}</p>
    {error && <p role="alert" className="alert">{error}</p>}
    {pilot && draft && <>
      <label style={{display:"grid",gap:5}}>Pilot concept
        <select value={selected} onChange={e=>setSelected(Number(e.target.value))}>
          {pilot.drafts.map((item,i)=><option key={item.day} value={i}>{item.creative.calendarDate} · {item.intent}</option>)}
        </select>
      </label>
      <h3>{draft.creative.selectedHook.text}</h3>
      <p className="muted small">Creative Studio: day {draft.day}, 30 seconds, {draft.hookId} hook. Select the exact fact below.</p>
      <p style={{overflowWrap:"anywhere"}}><b>Fact:</b> {draft.creative.selectedFact}</p>
      <ol>{draft.creative.scenes.map(scene=><li key={scene.n}><b>{scene.startSec}–{scene.endSec}s · {scene.role}</b><p style={{overflowWrap:"anywhere"}}>{scene.voiceover}</p><p className="muted small">{scene.visual}</p></li>)}</ol>
      <p style={{overflowWrap:"anywhere"}}><b>CTA:</b> {draft.creative.cta} · {draft.creative.destination}</p>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed the current facts, release status, destination, and selected channels. I will use owned or licensed uploads.</label>
      <button className="primary" disabled={!confirmed} onClick={download}><Icon name="download" size={15} />Export pilot pack (.json)</button>
      <p className="muted small">Export only. Recreate the chosen selection in Creative Studio below, upload footage, render and approve the exact result, then schedule a manual dry run. No analytics numbers are prefilled. Actual hosting costs may still apply.</p>
    </>}
  </section>;
}
