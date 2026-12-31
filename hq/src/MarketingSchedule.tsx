import { MarketingPublish } from "./MarketingPublish";
import { useEffect, useRef, useState } from "react";
import { PLATFORM, type DryRun } from "./marketing-schedule";
import type { Packet } from "./marketing-approval";
import type { Channel } from "./campaign-intelligence";
import { PRODUCTS, type ProductKey } from "./marketing-profile";
import { Icon, PlatformIcon } from "./icons";
type Item={id:string;reviewRevision:number;approvalStatus:string;productKey?:ProductKey;channels:Channel[];packet:Packet|null;record:DryRun|null;stale:boolean};
type Account={id:string;platform:string;label:string;eligible:boolean};
type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
const LABEL:Record<Channel,string>={youtube_shorts:"YouTube Shorts",instagram_reels:"Instagram Reels",facebook_reels:"Facebook Reels"};
const ist=(iso:string)=>new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}).format(new Date(iso))+" IST";
export function MarketingSchedule({api}:{api:Api}){
  const [items,setItems]=useState<Item[]>([]);
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [workerEnabled,setWorkerEnabled]=useState(false);
  const [chosen,setChosen]=useState<Record<string,Partial<Record<Channel,string>>>>({});
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState("");
  const [reload,setReload]=useState(0);
  const [clock,setClock]=useState(Date.now());
  const lock=useRef(false);
  useEffect(()=>{const timer=window.setInterval(()=>setClock(Date.now()),30000);return()=>window.clearInterval(timer);},[]);
  useEffect(()=>{
    const c=new AbortController();setLoading(true);setChosen({});
    void Promise.all([api<{items:Item[]}>({action:"schedule-list"},c.signal),api<{accounts:Account[];workerEnabled:boolean}>({action:"schedule-options"},c.signal)])
      .then(([i,a])=>{if(!c.signal.aborted){setItems(i.items);setAccounts(a.accounts);setWorkerEnabled(a.workerEnabled===true);setClock(Date.now());}})
      .catch(e=>{if(!c.signal.aborted){setItems([]);setAccounts([]);setWorkerEnabled(false);setMessage(e instanceof Error?e.message:"Dry-run queue unavailable");}})
      .finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return()=>c.abort();
  },[api,reload]);
  async function action(item:Item,kind:"schedule-create"|"schedule-run"|"schedule-cancel"|"schedule-auto-enable"|"schedule-auto-disable"){
    if(lock.current)return;
    if(!window.confirm(kind==="schedule-create"?"Queue this exact approved reel and selected accounts for a dry-run only?":kind==="schedule-run"?"Run the simulation now? No social API is called or post created.":kind==="schedule-auto-enable"?"Enable background simulation for this approved reel? No provider calls or social posting.":kind==="schedule-auto-disable"?"Pause automatic processing for this reel?":"Cancel this dry-run record?"))return;
    lock.current=true;setBusy(true);setMessage("");
    try{
      const r=await api<{record:DryRun}>({action:kind,jobId:item.id,expectedReviewRevision:item.reviewRevision,expectedScheduleRevision:item.record?.revision??0,
        ...(kind==="schedule-create"?{destinations:chosen[item.id]}:{})});
      setMessage(r.record.history.at(-1)?.message??"Dry-run record updated");
    }catch(e){setMessage(e instanceof Error?e.message:"Dry-run request failed");}
    finally{lock.current=false;setBusy(false);setReload(n=>n+1);}
  }
  const sorted=[...items].sort((a,b)=>(a.record?.dueAt??a.packet?.scheduledAt??"").localeCompare(b.record?.dueAt??b.packet?.scheduledAt??""));
  return <section className="card">
    <header><div><h2><Icon name="clock" size={16} />Publishing queue</h2><p className="muted small">Simulation queue · Controlled live publishing is separate and disabled by default.</p></div><span className="badge">Simulation</span></header>
    <p className="small">Worker configuration: {workerEnabled?"Enabled (scheduler must be configured separately)":"Paused / not configured"}. Individual reels must opt in. Refresh to see latest results.</p>
    <p className="muted small">Recent queue: {items.filter(i=>!i.stale&&i.record?.automatic).length} automatic · {items.filter(i=>i.record?.status==="simulated").length} simulated · {items.filter(i=>i.record?.status==="blocked").length} blocked · {items.filter(i=>i.record?.status==="blocked"&&i.record.attempts>=5).length} attempts exhausted.</p>
    <div className="controls"><button disabled={busy||loading} onClick={()=>{setMessage("");setReload(n=>n+1);}}><Icon name="refresh" size={15} />Refresh queue</button></div>
    {message&&<p role="status" className="alert">{message}</p>}
    {loading&&<p>Loading approved reels and destinations…</p>}
    {!loading&&!items.length&&<p className="muted">No approved reels yet. Approve a completed reel and connect your accounts first.</p>}
    {sorted.map(item=>{
      const record=item.record;
      const canCreate=item.approvalStatus==="approved"&&!!item.packet&&(!record||record.approvalRevision<item.reviewRevision);
      const canRun=!!record&&!item.stale&&["queued","blocked"].includes(record.status)&&Date.parse(record.dueAt)<=clock&&record.attempts<5;
      const canCancel=!!record&&["queued","blocked"].includes(record.status);
      const canAutoEnable=!!record&&!item.stale&&canCancel&&!record.automatic&&record.attempts<5&&workerEnabled;
      return <div key={item.id} style={{borderTop:"1px solid var(--border,#7775)",paddingBlock:12,display:"grid",gap:8}}>
        <header><div><b>{item.productKey?PRODUCTS[item.productKey]:"Rendered reel"}</b><p className="muted small">{item.id.slice(0,8)} · approval revision {item.reviewRevision}</p></div>
          <span className="badge">{item.stale?"Approval changed":record?.status??item.approvalStatus}</span></header>
        <p className="small">Approved time: {item.packet?.scheduledAt?ist(item.packet.scheduledAt):"Immediate dry-run when queued"}</p>
        {item.packet?.platforms.map(p=><details key={p.channel}><summary><PlatformIcon of={p.channel} size={14} /> {LABEL[p.channel]} · approved copy</summary><b>{p.title}</b><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{p.caption}</p><p>{p.hashtags.join(" ")}</p></details>)}
        {record&&<><p className="small">Dry-run due: {ist(record.dueAt)} · attempts {record.attempts}/5 · revision {record.revision}</p>
          <p className="small">Automation: {record.automatic?"Enabled":"Off"}{record.nextAttemptAt?" · Next attempt "+ist(record.nextAttemptAt):""}</p>
          {record.status==="blocked"&&record.attempts>=5&&<p role="alert">Automatic retries exhausted. Cancel this record or review a new revision.</p>}
          {record.history.at(-1)?.message&&<p className="small" role="status">{record.history.at(-1)?.message}</p>}
          <ul>{record.destinations.map(d=><li key={d.channel}>{LABEL[d.channel]}: {d.label}</li>)}</ul>
          {item.stale&&<p role="alert">The approval changed. This record cannot execute again.</p>}
          {record.status==="simulated"&&<p className="small">Simulation completed. No social media post was made.</p>}
          <div className="controls"><button disabled={busy||loading||!canRun} onClick={()=>void action(item,"schedule-run")}>{record.status==="blocked"?"Retry dry-run":"Run due dry-run"}</button>{canCancel&&<button disabled={busy||loading} onClick={()=>void action(item,"schedule-cancel")}>Cancel</button>}</div>
          <div className="controls">{record.automatic?<button disabled={busy||loading} onClick={()=>void action(item,"schedule-auto-disable")}>Pause automatic dry-run</button>:canAutoEnable?<button disabled={busy||loading} onClick={()=>void action(item,"schedule-auto-enable")}>Enable automatic dry-run</button>:null}</div>
          <details><summary>Dry-run history ({record.history.length})</summary><ul>{[...record.history].reverse().map(e=><li key={e.revision}>{ist(e.at)} · {e.action} · {e.message}</li>)}</ul></details>
        </>}
        {record&&<MarketingPublish api={api} jobId={item.id} reviewRevision={item.reviewRevision} record={record} packet={item.packet} stale={item.stale}/>}
        {canCreate&&<fieldset disabled={busy||loading} style={{display:"grid",gap:8,padding:10,minWidth:0,border:"1px solid var(--border,#7775)"}}>
          <legend>Select exact destinations</legend>
          {item.channels.map(channel=><label key={channel}>{LABEL[channel]}<select value={chosen[item.id]?.[channel]??""} onChange={e=>setChosen(prev=>({...prev,[item.id]:{...prev[item.id],[channel]:e.target.value}}))}>
            <option value="">Select account</option>{accounts.filter(a=>a.platform===PLATFORM[channel]).map(a=><option key={a.id} value={a.id} disabled={!a.eligible}>{a.label}{a.eligible?"":" — reconnect / grants not recorded"}</option>)}</select></label>)}
          <p className="muted small">Uses stored grants and token status only. Live permission checks and real publishing are not exercised here. Copy or time changes require a new approval revision.</p>
          <button className="primary" disabled={!item.channels.length||!item.channels.every(c=>chosen[item.id]?.[c])} onClick={()=>void action(item,"schedule-create")}>Queue dry-run</button>
        </fieldset>}
      </div>;
    })}
    <p className="muted small">Queued items become eligible at the approved time (IST displayed). Click Run due dry-run for manual simulation, or opt into the background worker after its scheduler is configured. No real post is scheduled.</p>
  </section>;
}

