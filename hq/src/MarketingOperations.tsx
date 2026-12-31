import type { DailyPilotReport } from "./marketing-live-pilot";
import {useEffect,useMemo,useRef,useState} from "react";
import {PRODUCTS,type Catalog} from "./marketing-profile";
import {istDate} from "./campaign-intelligence";
import {buildTrackingLink,productPilotReadiness,summarizePilot,goalLabel,channelLabels,type PilotRow,type Tracking} from "./marketing-operation";
import { Icon } from "./icons";
type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
const display=(n:number|null)=>n===null?"Not reported":n.toLocaleString("en-IN");
export function MarketingOperations({api,catalog}:{api:Api;catalog:Catalog|null}){
 const [rows,setRows]=useState<PilotRow[]>([]),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[truncated,setTruncated]=useState(false),[reload,setReload]=useState(0),[message,setMessage]=useState("");
 const [day,setDay]=useState(istDate),[kitId,setKitId]=useState(""),[start,setStart]=useState(istDate),[selected,setSelected]=useState(""),[postKey,setPostKey]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState(""),[sessions,setSessions]=useState(""),[converted,setConverted]=useState(""),[attested,setAttested]=useState(false),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const [daily,setDaily]=useState<DailyPilotReport|null>(null),[dailyBusy,setDailyBusy]=useState(false);
 async function prepareDaily(){if(dailyBusy)return;setDailyBusy(true);setDaily(null);try{const r=await api<{report:DailyPilotReport}>({action:"pilot-daily-report"});setDaily(r.report);}catch{setMessage("Daily report unavailable; matching M12 API must be deployed.");}finally{setDailyBusy(false);}}
 function downloadDaily(){if(!daily)return;const url=URL.createObjectURL(new Blob([JSON.stringify(daily,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="creatorflow-daily-"+daily.date+".json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
 useEffect(()=>{const c=new AbortController();setLoading(true);setFailed(false);setRows([]);setSelected("");setAttested(false);void api<{pilotVersion?:number;rows:PilotRow[];truncated:boolean}>({action:"analytics-list",days:180},c.signal).then(r=>{if(!c.signal.aborted){if(r.pilotVersion!==1||!Array.isArray(r.rows)){setFailed(true);return;}setRows(r.rows);setTruncated(r.truncated);}}).catch(()=>{if(!c.signal.aborted)setFailed(true);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[api,reload]);
 const ready=useMemo(()=>catalog?productPilotReadiness(catalog):[],[catalog]);
 const kit=catalog?.kits.find(k=>k.id===kitId);
 let link:Tracking|null=null,linkError="";
 try{if(kit?.profile&&start)link=buildTrackingLink(kit.profile.destination,kit.profile.productKey,kit.id,start);}catch(e){linkError=e instanceof Error?e.message:"Could not prepare link";}
 const summary=useMemo(()=>summarizePilot(rows,day||istDate()),[rows,day]);
 const row=rows.find(r=>r.id===selected);
 const tracking=row?.tracking;
 const anchorKit=catalog?.kits.find(k=>k.id.toLowerCase()===tracking?.kitId&&k.profile?.destination===tracking?.destination);
 const goal=anchorKit?.profile?.goal;
 const evidence=row?.performance?.entries.filter(e=>e.approvalRevision===row.reviewRevision&&row.channels.includes(e.channel))??[];
 const candidates=rows.filter(r=>r.measurement&&!r.measurement.removed||(!r.invalid&&r.approvalStatus==="approved"&&r.tracking&&r.performance?.entries.some(e=>e.approvalRevision===r.reviewRevision&&r.channels.includes(e.channel))));
 const duplicateAnchor=!!tracking&&rows.some(r=>r.id!==selected&&r.measurement?.campaign===tracking.campaign&&!r.measurement.removed);
 function select(id:string){const r=rows.find(x=>x.id===id),m=r?.measurement;setSelected(id);setPostKey(m?.postKey??"");setFrom(m?.from??r?.tracking?.start??"");setTo(m?.to??(r?.tracking&&r.tracking.end<istDate()?r.tracking.end:istDate()));setSessions(m?String(m.sessions):"");setConverted(m?.convertedSessions==null?"":String(m.convertedSessions));setAttested(false);}
 async function save(remove:boolean){
  if(!row||lock.current||(!remove&&(!tracking||!goal||!attested||duplicateAnchor||truncated||!evidence.some(e=>e.postKey===postKey))))return;
  if(remove&&!window.confirm("Remove this campaign observation from reporting?"))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const count=(v:string)=>{if(!/^\d+$/.test(v))throw new Error("Enter observed whole numbers; zero must be observed.");return Number(v);};
   await api({action:remove?"approval-campaign-remove":"approval-campaign-record",jobId:row.id,expectedReviewRevision:row.reviewRevision,expectedMeasurementRevision:row.measurement?.revision??0,...(remove?{confirm:true}:{postKey,measurement:{campaign:tracking!.campaign,from,to,sessions:count(sessions),convertedSessions:goal==="awareness"?null:count(converted),attested:true}})});
   setMessage(remove?"Observation removed from reporting.":"Manual campaign observation saved. Not a verified transaction or platform metric.");setReload(n=>n+1);
  }catch(e){setMessage(e instanceof Error?e.message:"Observation unavailable");}
  finally{lock.current=false;setBusy(false);}
 }
 function download(){const blob=new Blob([JSON.stringify({version:1,reviewDate:day,source:"owner_scoped_workflow_and_manual_reports",cohort:"latest 300 completed renders in 180 days",truncated,summary},null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="creatorflow-pilot-review-"+day+".json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section className="card">
 <header><div><h2><Icon name="checklist" size={16} />Production pilot & daily review</h2><p className="muted small">Product readiness, controlled publication evidence and campaign-level destination reporting.</p></div><button disabled={loading||busy} onClick={()=>setReload(n=>n+1)}>Refresh</button></header>
 <h3>Product readiness</h3>
 {!catalog?<p className="muted small">Waiting for product registry. Readiness unknown.</p>:<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12}}>{ready.map(p=><div key={p.product} style={{border:"1px solid var(--border,#7775)",borderRadius:8,padding:12}}><b>{PRODUCTS[p.product]}</b><p className="small">{p.objective}</p><span className="badge">{p.ready?"Brief ready for review":"Brief incomplete"}</span>{p.kits.length?p.kits.map(k=><details key={k.id}><summary>{k.name} · {k.release} / {k.goal}</summary>{k.issues.length?<ul>{k.issues.map(i=><li key={i}>{i}</li>)}</ul>:<p>Check live destination, facts and rights before release.</p>}</details>):<p className="muted small">Create and save a dedicated Brand Kit.</p>}</div>)}</div>}
 <h3>Prepare a 30-day campaign link</h3>
 <div style={{display:"grid",gap:8}}>
 <label>Saved Brand Kit<select value={kitId} onChange={e=>setKitId(e.target.value)}><option value="">Select kit</option>{ready.flatMap(p=>p.kits.filter(k=>!k.issues.length).map(k=><option key={k.id} value={k.id}>{PRODUCTS[p.product]} · {k.name}</option>))}</select></label>
 <label>Campaign start (IST)<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
 {linkError&&<p role="alert">{linkError}</p>}
 {link&&<><p className="small">Campaign: <b style={{overflowWrap:"anywhere"}}>{link.campaign}</b> · {link.start} to {link.end}</p><label>Tagged destination<input readOnly value={link.destination} onFocus={e=>e.target.select()}/></label><button onClick={()=>void navigator.clipboard.writeText(link!.destination).then(()=>setMessage("Link copied. Verify it, then save it in the product brief before generating a reel.")).catch(()=>setMessage("Clipboard unavailable; select and copy the link manually."))}>Copy tagged link</button><p className="muted small">Manually verify the link and save it as the brief destination before rendering and review. Existing approval is not modified. Tags identify a shared campaign, not an individual platform. Destination analytics must actually capture the tags.</p></>}
 </div>
 <h3>Previous completed day report (IST)</h3>
 <p className="muted small">Generate the same aggregate report a separately configured scheduler can retrieve. No email, Telegram or WhatsApp message is sent.</p>
 <button disabled={dailyBusy} onClick={()=>void prepareDaily()}>{dailyBusy?"Preparing…":"Prepare yesterday's daily report"}</button>
 {daily&&<><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",font:"inherit"}}>{daily.text}</pre><div className="controls"><button onClick={()=>void navigator.clipboard.writeText(daily.text).then(()=>setMessage("Daily report copied.")).catch(()=>setMessage("Clipboard unavailable; download JSON instead."))}>Copy report text</button><button onClick={downloadDaily}>Download report JSON</button></div></>}
 <h3>Daily review (IST)</h3>
 <label>Review date<input type="date" max={istDate()} value={day} onChange={e=>{if(e.target.value)setDay(e.target.value);}}/></label>
 {loading?<p>Loading protected workflow evidence…</p>:failed?<p role="alert">Review unavailable or matching M11 API is not deployed. No metrics inferred.</p>:<>
 {truncated&&<p role="alert">Latest 300 completed renders in 180 days only. Measurement capture is disabled here until results are complete; older or duplicate reports may be missing.</p>}
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:10}}>{summary.products.map(p=><div key={p.product} style={{padding:12,border:"1px solid var(--border,#7775)",borderRadius:8}}><b>{PRODUCTS[p.product]}</b>{Object.entries({"Completed on day":p.completedToday,"Provider accepted on day":p.submittedToday,"Currently approved":p.approved,"Current simulations":p.simulated,"Processing (all dates)":p.processing,"Needs reconciliation":p.reconciliation,"Invalid rows":p.invalid}).map(([name,value])=><div key={name} style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:6}}><span className="small">{name}</span><strong>{value}</strong></div>)}</div>)}</div>
 <p className="muted small">Daily counts use render completion or latest accepted-at timestamp, not publication visibility. Remaining counts describe the loaded 180-day cohort now. {summary.unassigned} unassigned completed renders are not included in product totals.</p>
 <h3>Campaign conversion evidence</h3>
 <p className="muted small">One observation per campaign tag; never sum overlapping cumulative snapshots or infer sales from simulated posts. Counts are manually attested destination-dashboard data, not payments or API-verified conversions.</p>
 {!summary.campaigns.length&&<p>No tagged approved render or recorded campaign in the loaded cohort.</p>}
 {summary.campaigns.map(c=><div key={c.id} style={{padding:10,border:"1px solid var(--border,#7775)",borderRadius:8,overflowWrap:"anywhere"}}><b>{c.productKey?PRODUCTS[c.productKey]:"Campaign"}</b><p className="small">{c.id}</p>{c.ambiguous?<p role="alert">Conflicting or duplicate campaign observations; excluded. Remove incorrect duplicate snapshots.</p>:c.measurement?<><p>{c.measurement.from} – {c.measurement.to} · {goalLabel[c.measurement.goal]}</p><p>Sessions: <b>{display(c.measurement.sessions)}</b> · converted sessions: <b>{display(c.measurement.convertedSessions)}</b> · rate: <b>{c.rate===null?"Not reported":c.rate.toFixed(2)+"%"}</b></p></>:<p className="muted small">No current, matching observation. {c.reported>0?"Recorded evidence is stale or no longer matches the approval/post.":""}</p>}</div>)}
 <fieldset disabled={busy||loading} style={{display:"grid",gap:8,minWidth:0}}><legend>Record campaign observation</legend><label>Campaign anchor reel<select value={selected} onChange={e=>select(e.target.value)}><option value="">Select reel with reported external post</option>{candidates.map(r=><option key={r.id} value={r.id}>{r.productKey?PRODUCTS[r.productKey]:"Reel"} · {r.id.slice(0,8)}</option>)}</select></label>
 {row&&<>{tracking&&<p className="small" style={{overflowWrap:"anywhere"}}>{tracking.campaign}</p>}{duplicateAnchor&&<p role="alert">Another reel already anchors this campaign. Use that record or remove the duplicate.</p>}
 <label>Actual reported post<select value={postKey} onChange={e=>{setPostKey(e.target.value);setAttested(false);}}><option value="">Select post</option>{evidence.map(e=><option key={e.postKey} value={e.postKey}>{channelLabels[e.channel]} · {e.postKey}</option>)}</select></label>
 <label>From (IST)<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setAttested(false);}}/></label><label>Through (IST)<input type="date" value={to} max={istDate()} onChange={e=>{setTo(e.target.value);setAttested(false);}}/></label>
 <label>Observed campaign sessions<input inputMode="numeric" value={sessions} onChange={e=>{setSessions(e.target.value);setAttested(false);}}/></label>
 {goal&&goal!=="awareness"&&<label>Sessions with {goalLabel[goal]} event<input inputMode="numeric" value={converted} onChange={e=>{setConverted(e.target.value);setAttested(false);}}/></label>}
 {!goal&&<p role="alert">Current saved destination/goal unavailable. Refresh the brief and approval before recording.</p>}
 <label><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)}/> I verified the exact campaign tag in the destination dashboard, actual post, IST date range and same-session conversion definition. These are observed counts, not estimates, orders or revenue.</label>
 <button className="primary" disabled={!goal||!tracking||!attested||!postKey||!sessions||goal!=="awareness"&&!converted||duplicateAnchor||truncated||row.approvalStatus!=="approved"} onClick={()=>void save(false)}>Save observed campaign metrics</button>
 {row.measurement&&!row.measurement.removed&&<button onClick={()=>void save(true)}>Remove recorded observation</button>}</>}
 </fieldset>
 <button disabled={busy} onClick={download}><Icon name="download" size={15} />Export daily review (.json)</button></>}
 {message&&<p role="status" className="alert">{message}</p>}
 <p className="muted small">Use the existing Campaign intelligence, Creative Studio, Approval, and Publishing queue to work through the pilot. No generation, scheduling, provider calls or live publication are initiated by this dashboard.</p>
 </section>;
}
