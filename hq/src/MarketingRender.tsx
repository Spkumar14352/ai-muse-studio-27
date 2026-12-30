import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import type { Creative, Role } from "./creative-orchestration";
import { MAX_RENDER_BYTES, mediaPath, mediaValid, renderManifest, type RenderMedia } from "./marketing-render";

type Job = { id:string; projectId:string; status:string; progress:number; createdAt:string; url?:string; metadata?:unknown };
const API=((import.meta.env.VITE_CF_API_URL as string|undefined)??"https://creatorflowai.prodxstore.com").replace(/\/+$/,"");
async function api<T>(body:Record<string,unknown>):Promise<T>{
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new Error("Sign in again.");
  const res=await fetch(API+"/api/hq/marketing",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(body)});
  const j=await res.json().catch(()=>({})) as T & {ok?:boolean;error?:string};
  if(!res.ok||!j.ok)throw new Error(j.error??"Render request failed");
  return j;
}
export function MarketingRenderSubmit({plan,assets,rights,start,day,stale,onBusy,generatedVoice,externalBusy}:{
  plan:Creative;assets:{role:Role;file:File}[];rights:boolean;start:string;day:number;stale:boolean;onBusy:(busy:boolean)=>void;generatedVoice?:File|null;externalBusy?:boolean;
}){
  const [availability,setAvailability]=useState<{enabled:boolean;available:boolean}|null>(null);
  const [voice,setVoice]=useState<File|null>(null);
  const [voiceRights,setVoiceRights]=useState(false);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState("");
  const [message,setMessage]=useState("");
  const [status,setStatus]=useState<Job|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const submitting=useRef(false);
  useEffect(()=>{if(generatedVoice&&!attempt){setVoice(generatedVoice);setVoiceRights(false);setConfirmed(false);}},[generatedVoice,attempt]);
  useEffect(()=>{setConfirmed(false);},[assets,rights,stale,voice,voiceRights]);
  const check=async()=>{try{setAvailability(await api<{enabled:boolean;available:boolean}>({action:"render-availability"}));setMessage("");}catch(e){setMessage(e instanceof Error?e.message:"Unavailable");}};
  const files=[...assets.map(a=>({role:a.role,file:a.file})),...(voice?[{role:"narration" as const,file:voice}]:[])];
  const media:RenderMedia[]=files.map(a=>({role:a.role,mime:a.file.type,size:a.file.size}));
  const valid=assets.length===6&&media.every(mediaValid)&&rights&&(!voice||voiceRights);
  const submit=async()=>{
    if(submitting.current||busy||externalBusy||attempt||stale||!valid||!availability?.available||!confirmed)return;
    submitting.current=true;setBusy(true);onBusy(true);
    try{
      const {data}=await supabase.auth.getSession();
      if(!data.session)throw new Error("Sign in again.");
      const owner=data.session.user.id,projectId=crypto.randomUUID();
      renderManifest(owner,projectId,plan,media,true);
      setAttempt(projectId);setMessage("Uploading original files…");
      for(const [index,a] of files.entries()){
        const path=mediaPath(owner,projectId,media[index]);
        const {error}=await supabase.storage.from("professional-render-inputs").upload(path,a.file,{contentType:a.file.type,upsert:false});
        if(error)throw new Error("Upload failed for "+a.role+". Partial uploads may remain.");
        setMessage("Uploaded "+(index+1)+"/"+files.length+" files");
      }
      setMessage("Submitting one render job…");
      const r=await api<{job?:Job;status?:string}>({action:"render-submit",projectId,kitId:plan.kitId,revision:plan.briefRevision,start,day,duration:plan.durationSec,hookId:plan.selectedHook.id,fact:plan.selectedFact,channels:plan.channels,media,rights:true});
      if(r.job)setStatus(r.job);
      setMessage("Render submitted. Use render history to monitor or recover after reload.");
    }catch(e){setMessage((e instanceof Error?e.message:"Submission failed")+". Do not repeat an ambiguous submission; check history.");}
    finally{submitting.current=false;setBusy(false);onBusy(false);}
  };
  const refresh=async()=>{if(!attempt)return;try{const r=await api<{job:Job}>({action:"render-status",projectId:attempt});setStatus(r.job);setMessage("");}catch(e){setMessage(e instanceof Error?e.message:"Status unavailable");}};
  return <div style={{borderTop:"1px solid var(--border, #7775)",marginTop:16,paddingTop:12}}>
    <h3>Produce MP4 with existing server worker</h3>
    <p className="muted small">1080 × 1920 · 30 FPS · six owned scenes · static overlays. No automatic publishing. Optional selected narration is trimmed/padded to runtime; verify sync manually.</p>
    <button disabled={busy||externalBusy} onClick={()=>void check()}>Check worker availability</button>
    {availability&&<p className="muted small">{availability.available?"Worker reports online":availability.enabled?"No worker online":"HQ rendering disabled by deployment configuration"}</p>}
    <p>{assets.length}/6 scene files · max {MAX_RENDER_BYTES/1024/1024} MiB per file. Native clip audio muted.</p>
    <label style={{display:"grid",gap:5}}>Optional owned narration (MP3, WAV, M4A, WebM)
      <input type="file" disabled={busy||externalBusy||!!attempt} accept="audio/mpeg,audio/wav,audio/mp4,audio/webm" onChange={e=>{setVoice(e.target.files?.[0]??null);setVoiceRights(false);setConfirmed(false);}}/>
    </label>
    {voice&&<><p>{voice.name} <button disabled={busy||externalBusy||!!attempt} onClick={()=>{setVoice(null);setVoiceRights(false);setConfirmed(false);}}>Remove</button></p>
      <label><input type="checkbox" disabled={busy||externalBusy||!!attempt} checked={voiceRights} onChange={e=>setVoiceRights(e.target.checked)}/> I own or have permission to use this recording.</label></>}
    <p className="muted small">Without narration the export is silent. Existing render worker has no app AI credit charge; hosting, storage and bandwidth may have costs. No provider rates are inferred.</p>
    <label style={{display:"block"}}><input type="checkbox" disabled={busy||externalBusy||!!attempt||stale} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirm the selected inputs and want to upload and queue this draft render.</label>
    <button className="primary" disabled={busy||externalBusy||!!attempt||stale||!valid||!confirmed||!availability?.available} onClick={()=>void submit()}>{busy?"Working…":"Upload and queue render"}</button>
    {attempt&&<p className="muted small" style={{overflowWrap:"anywhere"}}>Attempt: {attempt} <button disabled={busy||externalBusy} onClick={()=>void refresh()}>Check status</button></p>}
    {message&&<p role="status">{message}</p>}
    {status&&<p>{status.status} · {Math.round(status.progress*100)}% {status.url&&<a href={status.url} target="_blank" rel="noopener noreferrer">Open verified MP4</a>}</p>}
  </div>;
}
export function MarketingRenderHistory(){
  const [jobs,setJobs]=useState<Job[]>([]);
  const [detail,setDetail]=useState<Job|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const load=async()=>{setBusy(true);setError("");try{setJobs((await api<{jobs:Job[]}>({action:"render-list"})).jobs);}catch(e){setError(e instanceof Error?e.message:"History unavailable");}finally{setBusy(false);}};
  const control=async(projectId:string,action:"render-status"|"render-cancel"|"render-retry")=>{
    setBusy(true);setError("");
    try{const r=await api<{job:Job}>({action,projectId});setDetail(r.job);setJobs(v=>v.map(j=>j.projectId===projectId?r.job:j));}
    catch(e){setError(e instanceof Error?e.message:"Request failed");}finally{setBusy(false);}
  };
  useEffect(()=>{void load();},[]);
  return <section className="card"><header><h2>Marketing render history</h2><button disabled={busy||externalBusy} onClick={()=>void load()}>Refresh</button></header>
    {error&&<p role="alert" className="alert">{error}</p>}
    {!jobs.length&&<p className="muted small">{busy?"Loading…":"No recent owned marketing jobs found."}</p>}
    {jobs.map(j=><div key={j.id} style={{marginBottom:12,overflowWrap:"anywhere"}}><b>{j.status}</b> · {Math.round(j.progress*100)}% · {j.createdAt}<div className="muted small">{j.projectId}</div>
      <div className="controls"><button disabled={busy||externalBusy} onClick={()=>void control(j.projectId,"render-status")}>Status / output</button>
      {["queued","preparing_assets","rendering","encoding","validating","uploading"].includes(j.status)&&<button disabled={busy||externalBusy} onClick={()=>{if(window.confirm("Cancel this render job?"))void control(j.projectId,"render-cancel");}}>Cancel</button>}
      {["failed","cancelled"].includes(j.status)&&<button disabled={busy||externalBusy} onClick={()=>{if(window.confirm("Retry the same saved inputs?"))void control(j.projectId,"render-retry");}}>Retry same job</button>}</div></div>)}
    {detail&&<div><b>{detail.status}</b> · {detail.projectId}{detail.url&&<p><a href={detail.url} target="_blank" rel="noopener noreferrer">Open completed MP4 (short-lived link)</a></p>}
      {detail.metadata!=null&&<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(detail.metadata,null,2)}</pre>}
      <p className="muted small">Worker metadata is technical evidence, not final human review or publishing approval.</p></div>}
  </section>;
}
