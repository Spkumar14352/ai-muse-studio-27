import {useEffect,useRef,useState} from "react";
import type {Channel} from "./campaign-intelligence";
import type {DryRun} from "./marketing-schedule";
import type {Packet} from "./marketing-approval";
import type {Publication,PublishOptions,Visibility} from "./marketing-publish";
import { PlatformIcon } from "./icons";
type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
const labels:Record<Channel,string>={youtube_shorts:"YouTube Shorts",instagram_reels:"Instagram Reels",facebook_reels:"Facebook Reels"};
type Status={publication:Publication|null;enabled:Channel[]};
export function MarketingPublish({api,jobId,reviewRevision,record,packet,stale}:{api:Api;jobId:string;reviewRevision:number;record:DryRun;packet:Packet|null;stale:boolean}){
 const [status,setStatus]=useState<Status|null>(null),[message,setMessage]=useState(""),[selected,setSelected]=useState<Channel|null>(null),[visibility,setVisibility]=useState<Visibility>("private"),[kids,setKids]=useState<"yes"|"no"|"">(""),[synthetic,setSynthetic]=useState<"yes"|"no"|"">(""),[feed,setFeed]=useState(false),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const lock=useRef(false);
 useEffect(()=>{const c=new AbortController();setStatus(null);setConfirm(false);void api<Status>({action:"approval-publish-status",jobId},c.signal).then(r=>{if(!c.signal.aborted)setStatus(r);}).catch(()=>{if(!c.signal.aborted)setMessage("Publication status unavailable; refresh.");});return()=>c.abort();},[api,jobId,reviewRevision,record.revision,reload]);
 const entry=status?.publication?.entries.find(e=>e.channel===selected),dest=record.destinations.find(d=>d.channel===selected),copy=packet?.platforms.find(p=>p.channel===selected);
 const active=!!status&&!!selected&&status.enabled.includes(selected)&&!stale&&record.status==="simulated"&&Date.parse(record.dueAt)<=Date.now()&&!status.publication?.entries.some(e=>e.state==="in_flight")&&(!entry||entry.state==="processing");
 function select(channel:Channel){const old=status?.publication?.entries.find(e=>e.channel===channel);setSelected(channel);setVisibility(old?.options.visibility??"private");setKids(old?(old.options.madeForKids?"yes":"no"):"");setSynthetic(old?(old.options.synthetic?"yes":"no"):"");setFeed(old?.options.shareToFeed??false);setConfirm(false);}
 async function submit(){
  if(lock.current||!active||!selected||!dest||!copy||!confirm||!kids||!synthetic||!status)return;
  const options:PublishOptions={visibility:selected==="youtube_shorts"?visibility:"public",madeForKids:kids==="yes",synthetic:synthetic==="yes",shareToFeed:selected==="instagram_reels"&&feed};
  if(!window.confirm("Authorize a REAL provider request to "+dest.label+" ("+dest.accountId+")? "+options.visibility+" audience. This is not a simulation."))return;
  lock.current=true;setBusy(true);setConfirm(false);
  try{const next=await api<Status>({action:entry?"approval-publish-continue":"approval-publish-start",jobId,channel:selected,expectedReviewRevision:reviewRevision,expectedScheduleRevision:record.revision,expectedPublicationRevision:status.publication?.revision??0,connectionId:dest.connectionId,accountId:dest.accountId,options,confirm:true});setStatus(next);setMessage("Attempt recorded. Review its state below; submitted does not prove public visibility.");}
  catch(e){setMessage(e instanceof Error?e.message:"Request not confirmed; refresh before taking any further action.");}finally{lock.current=false;setBusy(false);setReload(n=>n+1);}
 }
 return <details style={{border:"1px solid var(--border,#7775)",padding:10,borderRadius:8}}><summary>Controlled publishing (real provider requests)</summary>
 <p className="muted small">Separate from simulation. Disabled by default; production owner must enable each platform after review. No automatic retries.</p>
 {status? <><p className="small">{status.enabled.length?"Enabled: "+status.enabled.map(c=>labels[c]).join(", "):"Live publishing is OFF."}</p>
 {status.publication?.entries.map(e=><p key={e.channel} className="small">{labels[e.channel]} · {e.state} · {e.accountId} · {e.providerId??"No confirmed provider ID"} · {new Date(e.updatedAt).toLocaleString()} {e.state==="uncertain"||e.state==="in_flight"?" — Reconcile in provider dashboard; do not retry.":e.state==="submitted"?" — API accepted; public visibility not verified.":""}</p>)}
 {record.destinations.map(d=><button key={d.channel} disabled={busy} onClick={()=>select(d.channel)}><PlatformIcon of={d.channel} size={15} />{labels[d.channel]} · {d.label}</button>)}
 {dest&&copy&&selected&&<fieldset disabled={busy||!active} style={{display:"grid",gap:8,minWidth:0,marginTop:8}}><legend>Confirm {labels[selected]} · {dest.label}</legend>
 <p className="small">Account ID: {dest.accountId} · Approval {reviewRevision} · Simulation {record.revision}</p><b>{copy.title}</b><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{copy.caption}</p><p>{copy.hashtags.join(" ")}</p>
 {selected==="youtube_shorts"?<label>Visibility<select value={visibility} disabled={!!entry} onChange={e=>{setVisibility(e.target.value as Visibility);setConfirm(false);}}><option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select></label>:<p>Public audience only. Synthetic or child-directed Meta content is blocked pending separate review.</p>}
 <label>Made for children?<select value={kids} disabled={!!entry} onChange={e=>{setKids(e.target.value as typeof kids);setConfirm(false);}}><option value="">Select explicitly</option><option value="no">No</option><option value="yes">Yes</option></select></label>
 <label>Requires altered/synthetic content disclosure?<select value={synthetic} disabled={!!entry} onChange={e=>{setSynthetic(e.target.value as typeof synthetic);setConfirm(false);}}><option value="">Select explicitly</option><option value="no">No</option><option value="yes">Yes</option></select></label>
 {selected==="instagram_reels"&&<label><input type="checkbox" checked={feed} disabled={!!entry} onChange={e=>{setFeed(e.target.checked);setConfirm(false);}}/> Also share to feed</label>}
 <label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> I authorize this exact approved content and account, confirm rights and platform disclosures, and understand this may create a real post.</label><button className="primary" disabled={!active||!confirm||!kids||!synthetic||(selected!=="youtube_shorts"&&(kids==="yes"||synthetic==="yes"))} onClick={()=>void submit()}>{entry?"Check Instagram processing and publish if ready":"Authorize one live publishing attempt"}</button></fieldset>}
 </>:<p>Loading publication state…</p>}
 <button disabled={busy} onClick={()=>setReload(n=>n+1)}>Refresh publication state</button>{message&&<p role="status">{message}</p>}</details>;
}
