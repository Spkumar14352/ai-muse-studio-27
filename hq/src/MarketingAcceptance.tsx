import { useRef, useState } from "react";
import type { AcceptanceReport } from "./marketing-acceptance";

type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
export function MarketingAcceptance({jobId,api,disabled}:{jobId:string;api:Api;disabled:boolean}){
  const [report,setReport]=useState<AcceptanceReport|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  async function run(){
    if(lock.current||disabled)return;
    lock.current=true;setBusy(true);setReport(null);setError("");
    try{const response=await api<{report:AcceptanceReport}>({action:"approval-acceptance",jobId});setReport(response.report);}
    catch(e){setError(e instanceof Error?e.message:"Acceptance check failed");}
    finally{lock.current=false;setBusy(false);}
  }
  function exportReport(){
    if(!report||disabled)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="dry-run-acceptance-"+jobId.slice(0,8)+".json";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section style={{borderTop:"1px solid var(--border,#7775)",paddingTop:12,marginTop:12}}>
    <h3>Workflow acceptance</h3>
    <p className="muted small">Read-only check of this stored reel, approval and simulation. No provider or publishing request is made.</p>
    <button disabled={busy||disabled} onClick={()=>void run()}>{busy?"Checking…":"Check current workflow"}</button>
    {error&&<p role="alert">{error}. No acceptance report available.</p>}
    {report&&<div style={{display:"grid",gap:8,marginTop:10}}>
      <b>{report.outcome==="simulation-verified"?"Stored simulation verified":"Action required"}</b>
      <p className="muted small">Snapshot: {new Date(report.checkedAt).toLocaleString()} · review {report.reviewRevision} · dry-run {report.scheduleRevision}. Refresh after any changes.</p>
      <ul style={{display:"grid",gap:8}}>{report.checks.map(c=><li key={c.id}><b>{c.label} — {c.status}</b><div className="small">{c.detail}</div></li>)}</ul>
      <p><b>Next:</b> {report.nextStep}</p>
      <p className="muted small">Actual publishing is not authorized by this snapshot. Verify live account and current offer separately.</p>
      <button disabled={disabled||busy} onClick={exportReport}>Download diagnostic snapshot (.json)</button>
    </div>}
  </section>;
}
