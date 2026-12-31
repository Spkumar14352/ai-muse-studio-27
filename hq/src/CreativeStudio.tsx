import { useEffect, useRef, useState } from "react";
import type { Profile } from "./marketing-profile";
import type { CalendarItem } from "./campaign-intelligence";
import { buildCreative, draftSrt, factChoices, hookVariants, promoSceneHandoff, qualityFindings, validAsset, type AssetRef, type Creative, type Duration, type Hook, type Role } from "./creative-orchestration";

import { MarketingMedia } from "./MarketingMedia";
import { MarketingRenderSubmit } from "./MarketingRender";
import { Icon } from "./icons";

type LocalAsset = AssetRef & { url: string; file: File };
const field = { display: "grid", gap: 5 } as const;
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url),1000);
}
export function CreativeStudio({ profile, calendar, kitId, revision }: { profile: Profile; calendar: CalendarItem[]; kitId: string; revision: string }) {
  const [day, setDay] = useState(1);
  const [duration, setDuration] = useState<Duration>(30);
  const [hookId, setHookId] = useState<Hook["id"]>("question");
  const facts = factChoices(profile);
  const [fact, setFact] = useState(facts[0] ?? "");
  const [plan, setPlan] = useState<Creative | null>(null);
  const [planKey, setPlanKey] = useState("");
  const [selected, setSelected] = useState<Role>("hook");
  const [assets, setAssets] = useState<LocalAsset[]>([]);
  const [rights, setRights] = useState(false);
  const [error, setError] = useState("");
  const [generatedVoice,setGeneratedVoice]=useState<File|null>(null);
  const [mediaBusy,setMediaBusy]=useState(false);
  const [renderBusy, setRenderBusy] = useState(false);
  const [renderRevision, setRenderRevision] = useState(0);
  const urls = useRef(new Map<Role, string>());
  useEffect(() => { const current = urls.current; return () => { current.forEach(u => URL.revokeObjectURL(u)); current.clear(); }; }, []);
  const item = calendar.find(i => i.day === day);
  const configKey = JSON.stringify({ item, duration, hookId, fact, kitId, revision });
  const stale = !!plan && configKey !== planKey;
  const hooks = hookVariants(profile, item?.theme);
  const scene = plan?.scenes.find(s => s.role === selected);
  const media = assets.find(a => a.role === selected);
  const manifest = assets.map(({role,fileName,mime,size,lastModified}) => ({role,fileName,mime,size,lastModified}));
  const findings = plan ? qualityFindings(plan, manifest, rights) : [];
  const clearMedia = () => { urls.current.forEach(u => URL.revokeObjectURL(u)); urls.current.clear(); setAssets([]); setRights(false); };
  const build = () => {
    if (!item) return;
    try {
      const next = buildCreative({profile,item,kitId,revision,duration,hookId,fact});
      clearMedia(); setGeneratedVoice(null); setRenderRevision(v=>v+1); setPlan(next); setPlanKey(configKey); setSelected("hook"); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not prepare creative draft."); }
  };
  const attach = (role: Role, file: File | undefined) => {
    if (!file || stale || renderBusy) return;
    if (!validAsset(file)) { setError("Select PNG, JPEG or WebP up to 20 MB, or MP4/WebM up to 200 MB."); return; }
    const old = urls.current.get(role); if (old) URL.revokeObjectURL(old);
    const url = URL.createObjectURL(file); urls.current.set(role,url);
    setAssets(a => [...a.filter(x => x.role !== role), {role,fileName:file.name,mime:file.type,size:file.size,lastModified:file.lastModified,url,file}]);
    setRights(false); setError("");
  };
  const detach = (role: Role) => {
    if(renderBusy)return;
    const url = urls.current.get(role); if (url) URL.revokeObjectURL(url);
    urls.current.delete(role); setAssets(a=>a.filter(x=>x.role!==role)); setRights(false);
  };
  const exportCreative = () => {
    if (!plan || stale) return;
    const handoff = { ...plan, createdAt: new Date().toISOString(), source: "rule_based_draft", brief: profile, media: manifest, ownerMediaRightsAttested: rights, mediaBytesIncluded: false, qualityFindings: findings, productionReadiness: findings.some(f=>f.severity==="blocker") ? "blocked" : "requires_human_review", promoScenes: promoSceneHandoff(plan), captionTiming: "scene-level estimates; real audio alignment required", noPublicationApproval: true };
    download(plan.productKey + "-creative-" + plan.calendarDate + ".json",JSON.stringify(handoff,null,2),"application/json");
  };

  return <section className="card">
    <header><div><h2><Icon name="studio" size={16} />Creative studio</h2><p className="muted small">Generate a rule-based creative draft from one calendar idea. Optional AI media and server rendering below; no automatic publishing.</p></div></header>
    <fieldset disabled={renderBusy||mediaBusy} style={{display:"grid",gap:10,border:0,padding:0,margin:0}}>
      <label style={field}>Calendar concept<select value={day} onChange={e=>setDay(Number(e.target.value))}>{calendar.map(i=><option key={i.day} value={i.day}>{i.date} · {i.theme} · {i.format}</option>)}</select></label>
      <label style={field}>Video duration<select value={duration} onChange={e=>setDuration(Number(e.target.value) as Duration)}><option value={30}>30 seconds</option><option value={60}>60 seconds (extended draft)</option></select></label>
      <fieldset style={{border:0,padding:0,margin:0}}><legend>Original hook options</legend>
        {hooks.map(h=><label key={h.id} style={{display:"block",marginBottom:8}}><input type="radio" name="creative-hook" checked={hookId===h.id} onChange={()=>setHookId(h.id)} /> {h.text}</label>)}
      </fieldset>
      <label style={field}>Fact to demonstrate (verbatim from brief)
        <select value={fact} onChange={e=>setFact(e.target.value)}>{facts.map(f=><option key={f} value={f}>{f}</option>)}</select>
      </label>
      <button className="primary" disabled={!item || !fact} onClick={build}>{plan?"Regenerate draft (clears media selection)":"Generate creative draft"}</button>
    </fieldset>
    {error && <p role="alert" className="alert">{error}</p>}
    {plan && <>
      {stale && <p role="status" className="alert">Inputs changed. Regenerate the creative before attaching media or exporting.</p>}
      <h3>Storyboard · {plan.durationSec}s · 9:16</h3>
      <div className="controls" role="group" aria-label="Select storyboard scene">{plan.scenes.map(s=><button key={s.role} aria-pressed={selected===s.role} className={selected===s.role?"primary":""} onClick={()=>setSelected(s.role)}>{s.n}. {s.role}</button>)}</div>
      {scene && <div style={{display:"flex",gap:16,flexWrap:"wrap",margin:"12px 0"}}>
        <div style={{position:"relative",width:"min(240px, 100%)",aspectRatio:"9 / 16",background:"#171726",color:"white",border:"1px solid #57566b",borderRadius:12,overflow:"hidden",display:"grid",placeItems:"center"}}>
          {media ? media.mime.startsWith("image/")
            ? <img src={media.url} alt="Selected local scene media" style={{width:"100%",height:"100%",objectFit:"contain"}} />
            : <video src={media.url} controls muted playsInline preload="metadata" style={{width:"100%",height:"100%",objectFit:"contain"}} />
            : <span style={{padding:20,textAlign:"center",color:"#d2cfdf"}}>{scene.shotType.replace(/_/g," ")}<br/>Media not selected</span>}
          <div style={{position:"absolute",top:"12%",left:"8%",right:"12%",padding:6,background:"#111c",borderRadius:4,textAlign:"center",fontSize:14,overflowWrap:"anywhere",pointerEvents:"none"}}>{scene.overlay}</div>
          <span style={{position:"absolute",bottom:"14%",left:"8%",fontSize:11,background:"#111c",padding:4,pointerEvents:"none"}}>{scene.startSec}–{scene.endSec}s · layout only</span>
        </div>
        <div style={{flex:"1 1 260px",minWidth:0}}>
          <h3>{scene.role} · {scene.startSec}–{scene.endSec}s</h3>
          <p><b>Narration:</b> {scene.voiceover}</p><p><b>Shot direction:</b> {scene.visual}</p>
          <p><b>Transition:</b> {scene.transition} · test caption safe zones on the actual target app.</p>
          <label style={field}>Select owned local media for this scene<input type="file" key={scene.role + ":" + planKey} disabled={stale||renderBusy||mediaBusy} accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" onChange={e=>{attach(scene.role,e.target.files?.[0]);e.currentTarget.value="";}} /></label>
          {media && <p style={{overflowWrap:"anywhere"}}>{media.fileName} <button disabled={renderBusy||mediaBusy} onClick={()=>detach(scene.role)}>Remove</button></p>}
          <p className="muted small">Local preview only; files are not uploaded or bundled in the export. Media playback is not a rendered reel.</p>
        </div>
      </div>}
      <div style={{overflowX:"auto"}}><table><thead><tr><th>Time</th><th>Beat</th><th>Voiceover / draft subtitles</th><th>Visual</th></tr></thead><tbody>
        {plan.scenes.map(s=><tr key={s.role}><td>{s.startSec}–{s.endSec}s</td><td>{s.role}</td><td>{s.voiceover}</td><td>{s.shotType.replace(/_/g," ")} · {assets.some(a=>a.role===s.role)?"Media selected":"Not selected"}</td></tr>)}
      </tbody></table></div>
      <h3>Voiceover script</h3><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{plan.voiceoverScript}</p>
      <h3>Caption and cover</h3><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{plan.caption}</p><p><b>Cover text:</b> {plan.thumbnailText}</p><p className="muted small">{plan.thumbnailConcept}</p>
      <label style={{display:"block"}}><input type="checkbox" disabled={stale || !assets.length || renderBusy || mediaBusy} checked={rights} onChange={e=>setRights(e.target.checked)}/> I own or have permission to use all selected media.</label>
      <h3>Draft quality checks</h3>
      <ul>{findings.map((f,i)=><li key={i}><b>{f.severity==="blocker"?"Production blocker":"Review"}:</b> {f.message}</li>)}</ul>
      <p className="muted small">No quality check verifies actual media, speech timing, product claims or approval. Export is an unapproved draft even if local blockers are clear.</p>
      <div className="controls">
        <button className="primary" disabled={stale} onClick={exportCreative}><Icon name="download" size={15} />Export creative draft (.json)</button>
        <button disabled={stale} onClick={()=>download(plan.productKey+"-"+plan.calendarDate+"-draft.srt",draftSrt(plan),"text/plain;charset=utf-8")}><Icon name="download" size={15} />Export draft subtitles (.srt)</button>
      </div>
      <MarketingMedia key={"ai-"+renderRevision} plan={plan} start={calendar[0]?.date??""} day={day} stale={stale} disabled={renderBusy} onImage={attach} onVoice={setGeneratedVoice} onBusy={setMediaBusy}/>
      <MarketingRenderSubmit key={renderRevision} generatedVoice={generatedVoice} externalBusy={mediaBusy} plan={plan} assets={assets} rights={rights} start={calendar[0]?.date??""} day={day} stale={stale} onBusy={setRenderBusy}/>
    </>}
  </section>;
}
