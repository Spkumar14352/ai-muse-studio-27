import { useRef, useState } from "react";
import type { Channel } from "./campaign-intelligence";
import type { LivePilotReport } from "./marketing-live-pilot";
import { channelLabels } from "./marketing-operation";
import type { AcceptanceReport } from "./marketing-acceptance";
import { Icon } from "./icons";

type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
export function MarketingAcceptance({jobId,api,disabled,channels}:{jobId:string;api:Api;disabled:boolean;channels:Channel[]}){
  const [report,setReport]=useState<AcceptanceReport|null>(null);
  const [live,setLive]=useState<LivePilotReport|null>(null);
  const [channel,setChannel]=useState<Channel|"">("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  async function run(){
    if(lock.current||disabled)return;
    lock.current=true;setBusy(true);setReport(null);setLive(null);setError("");
    try{const response=await api<{report:AcceptanceReport}>({action:"approval-acceptance",jobId});setReport(response.report);}
    catch(e){setError(e instanceof Error?e.message:"Acceptance check failed");}
    finally{lock.current=false;setBusy(false);}
  }
  async function verifyLive(){
    if(lock.current||disabled||!channel||report?.outcome!=="simulation-verified")return;
    if(!window.confirm("Check this exact approved account using read-only official provider requests? No upload or post will be created."))return;
    lock.current=true;setBusy(true);setLive(null);setError("");
    try{const r=await api<{liveReport:LivePilotReport}>({action:"approval-live-pilot",jobId,channel,expectedReviewRevision:report.reviewRevision,expectedScheduleRevision:report.scheduleRevision,confirmReadOnly:true});setLive(r.liveReport);}
    catch(e){setError(e instanceof Error?e.message:"Live read-only check unavailable");}
    finally{lock.current=false;setBusy(false);}
  }
  function exportLive(){
    if(!live||disabled)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(live,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="live-pilot-read-only-"+jobId.slice(0,8)+".json";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportReport(){
    if(!report||disabled)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="dry-run-acceptance-"+jobId.slice(0,8)+".json";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section style={{borderTop:"1px solid var(--border,#7775)",paddingTop:12,marginTop:12}}>
    <h3>Workflow acceptance</h3>
    <p className="muted small">Check stored reel, approval and simulation first; optional live account verification is a separate read-only action. No publishing occurs.</p>
    <button disabled={busy||disabled} onClick={()=>void run()}>{busy?"Checking…":"Check current workflow"}</button>
    {error&&<p role="alert">{error}. Refresh before relying on the result.</p>}
    {report&&<div style={{display:"grid",gap:8,marginTop:10}}>
      <b>{report.outcome==="simulation-verified"?"Stored simulation verified":"Action required"}</b>
      <p className="muted small">Snapshot: {new Date(report.checkedAt).toLocaleString()} · review {report.reviewRevision} · dry-run {report.scheduleRevision}. Refresh after any changes.</p>
      <ul style={{display:"grid",gap:8}}>{report.checks.map(c=><li key={c.id}><b>{c.label} — {c.status}</b><div className="small">{c.detail}</div></li>)}</ul>
      <p><b>Next:</b> {report.nextStep}</p>
      <p className="muted small">Actual publishing is not authorized by this snapshot. Verify live account and current offer separately.</p>
      <button disabled={disabled||busy} onClick={exportReport}><Icon name="download" size={15} />Download diagnostic snapshot (.json)</button>
      {report.outcome==="simulation-verified"&&<fieldset disabled={busy||disabled} style={{display:"grid",gap:8,minWidth:0}}><legend>Live pilot account preflight</legend>
        <label>Approved destination<select value={channel} onChange={e=>{setChannel(e.target.value as Channel|"");setLive(null);}}><option value="">Select platform</option>{channels.map(c=><option key={c} value={c}>{channelLabels[c]}</option>)}</select></label>
        <button disabled={!channel} onClick={()=>void verifyLive()}>{busy?"Checking…":"Verify exact approved account (read-only)"}</button>
        {live&&<><p><b>{channelLabels[live.channel]} · {live.identityStatus}</b></p><p>{live.detail}</p><p className="small">Checked {new Date(live.checkedAt).toLocaleString()} · approval {live.reviewRevision} · simulation {live.scheduleRevision}</p>
          <p className="small">Campaign link: {live.tracking==="tagged"?"Tagged — tracking capture unverified":"Not tagged"}. Controlled publish switch: {live.controlledPublishingEnabled?"enabled":"disabled"}. Write permission, actual publication and attribution remain unverified.</p>
          <button onClick={exportLive}>Download live read-only evidence</button></>}
       </fieldset>}
    </div>}
  </section>;
}
