import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { draftSrt, type Creative, type Role } from "./creative-orchestration";
import { DEFAULT_PRODUCTION, PRODUCT_NAMES, type ProductionOptions } from "./marketing-production";
import { MAX_RENDER_BYTES, mediaPath, mediaValid, renderManifest, type RenderMedia } from "./marketing-render";
import { Icon } from "./icons";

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
  const [music,setMusic]=useState<File|null>(null);
  const [production,setProduction]=useState<ProductionOptions>({...DEFAULT_PRODUCTION});
  const [coverBusy,setCoverBusy]=useState(false);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState("");
  const [message,setMessage]=useState("");
  const [status,setStatus]=useState<Job|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const submitting=useRef(false);
  useEffect(()=>{if(generatedVoice&&!attempt){setVoice(generatedVoice);setVoiceRights(false);setConfirmed(false);}},[generatedVoice,attempt]);
  useEffect(()=>{setConfirmed(false);},[assets,rights,stale,voice,voiceRights,music,production]);
  const check=async()=>{try{setAvailability(await api<{enabled:boolean;available:boolean}>({action:"render-availability"}));setMessage("");}catch(e){setMessage(e instanceof Error?e.message:"Unavailable");}};
  const files=[...assets.map(a=>({role:a.role,file:a.file})),...(voice?[{role:"narration" as const,file:voice}]:[]),...(music?[{role:"music" as const,file:music}]:[])];
  const media:RenderMedia[]=files.map(a=>({role:a.role,mime:a.file.type,size:a.file.size}));
  let validation="";
  if(assets.length===6){
    try{renderManifest("11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222",plan,media,true,production);}
    catch(e){validation=e instanceof Error?e.message:"Invalid media settings";}
  }
  const valid=assets.length===6&&media.every(mediaValid)&&rights&&(!voice||voiceRights)&&(!music||production.musicRights)&&!validation; 
  const locked=busy||externalBusy||!!attempt||stale;
  const createCover=async()=>{
    const image=assets.find(a=>a.role==="hook"&&a.file.type.startsWith("image/"));
    if(!image||coverBusy||stale)return;
    setCoverBusy(true);setMessage("");
    const url=URL.createObjectURL(image.file);
    try{
      const bitmap=new Image();bitmap.src=url;await bitmap.decode();
      const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1920;
      const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas not available");
      const scale=Math.max(1080/bitmap.width,1920/bitmap.height);
      ctx.drawImage(bitmap,(1080-bitmap.width*scale)/2,(1920-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);
      const gradient=ctx.createLinearGradient(0,680,0,1920);gradient.addColorStop(0,"rgba(10,12,23,0)");gradient.addColorStop(0.65,"rgba(10,12,23,0.82)");gradient.addColorStop(1,"#0a0c17");
      ctx.fillStyle=gradient;ctx.fillRect(0,0,1080,1920);
      ctx.fillStyle="#fff";ctx.font="600 40px system-ui, sans-serif";ctx.textAlign="center";ctx.fillText(PRODUCT_NAMES[plan.productKey],540,1190,864);
      ctx.font="bold 72px system-ui, sans-serif";
      const lines:string[]=[];for(const word of plan.thumbnailText.split(/\s+/)){const previous=lines.at(-1);if(previous&&ctx.measureText(previous+" "+word).width<=864)lines[lines.length-1]=previous+" "+word;else lines.push(word);}
      if(lines.length>5)throw new Error("Cover headline is too long; select another hook");
      lines.forEach((line,i)=>ctx.fillText(line,540,1300+i*92,864));
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));if(!blob)throw new Error("Cover could not be encoded");
      const out=URL.createObjectURL(blob);const a=document.createElement("a");a.href=out;a.download=plan.productKey+"-cover.png";a.click();window.setTimeout(()=>URL.revokeObjectURL(out),1000);
      setMessage("Cover downloaded. Review image crop and Telugu lettering before use.");
    }catch(e){setMessage(e instanceof Error?e.message:"Cover could not be created");}
    finally{URL.revokeObjectURL(url);setCoverBusy(false);}
  };
  const submit=async()=>{
    if(submitting.current||busy||externalBusy||attempt||stale||!valid||!availability?.available||!confirmed)return;
    submitting.current=true;setBusy(true);onBusy(true);
    try{
      const {data}=await supabase.auth.getSession();
      if(!data.session)throw new Error("Sign in again.");
      const owner=data.session.user.id,projectId=crypto.randomUUID();
      renderManifest(owner,projectId,plan,media,true,production);
      setAttempt(projectId);setMessage("Uploading original files…");
      for(const [index,a] of files.entries()){
        const path=mediaPath(owner,projectId,media[index]);
        const {error}=await supabase.storage.from("professional-render-inputs").upload(path,a.file,{contentType:a.file.type,upsert:false});
        if(error)throw new Error("Upload failed for "+a.role+". Partial uploads may remain.");
        setMessage("Uploaded "+(index+1)+"/"+files.length+" files");
      }
      setMessage("Submitting one render job…");
      const r=await api<{job?:Job;status?:string}>({action:"render-submit",projectId,kitId:plan.kitId,revision:plan.briefRevision,start,day,duration:plan.durationSec,hookId:plan.selectedHook.id,fact:plan.selectedFact,channels:plan.channels,media,rights:true,production});
      if(r.job)setStatus(r.job);
      setMessage("Render submitted. Use render history to monitor or recover after reload.");
    }catch(e){setMessage((e instanceof Error?e.message:"Submission failed")+". Do not repeat an ambiguous submission; check history.");}
    finally{submitting.current=false;setBusy(false);onBusy(false);}
  };
  const refresh=async()=>{if(!attempt)return;try{const r=await api<{job:Job}>({action:"render-status",projectId:attempt});setStatus(r.job);setMessage("");}catch(e){setMessage(e instanceof Error?e.message:"Status unavailable");}};
  return <div style={{borderTop:"1px solid var(--border, #7775)",marginTop:16,paddingTop:12}}>
    <h3>Produce MP4 with existing server worker</h3>
    <p className="muted small">1080 × 1920 · 30 FPS · six owned scenes · optional motion, timed subtitles and music mix. No automatic publishing. Review recording duration and timing before submitting.</p>
    <button disabled={busy||externalBusy} onClick={()=>void check()}>Check worker availability</button>
    {availability&&<p className="muted small">{availability.available?"Worker reports online":availability.enabled?"No worker online":"HQ rendering disabled by deployment configuration"}</p>}
    <p>{assets.length}/6 scene files · max {MAX_RENDER_BYTES/1024/1024} MiB per file. Native clip audio muted.</p>
    <fieldset disabled={locked} style={{display:"grid",gap:10,border:"1px solid var(--border,#7775)",padding:12}}>
      <legend>Production settings</legend>
      <label>Visual framing <select value={production.motion} disabled={production.captions==="timed"} onChange={e=>setProduction(p=>({...p,motion:e.target.value as ProductionOptions["motion"]}))}><option value="static">Static</option><option value="gentle">Gentle motion on illustrative stills</option></select></label>
      <label>Overlay mode <select value={production.captions} onChange={e=>{const timed=e.target.value==="timed";setProduction(p=>({...p,captions:timed?"timed":"storyboard",srt:timed?draftSrt(plan):"",motion:timed?"static":p.motion,brandEndCard:timed?false:p.brandEndCard}));}}><option value="storyboard">Storyboard text</option><option value="timed">Reviewed timed subtitles (SRT)</option></select></label>
      {production.captions==="timed"?<>
        <p className="muted small">Edit these estimated timestamps against your actual recording. This is not automatic speech recognition. Captions must exactly match the narration script. Static framing preserves continuity.</p>
        <label>Load reviewed SRT<input type="file" accept=".srt,text/plain" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>24000){setMessage("SRT file too large");return;}try{const s=await f.text();if(s.length>6000)throw new Error("SRT text too long");setProduction(p=>p.captions==="timed"?{...p,srt:s}:p);}catch(err){setMessage(err instanceof Error?err.message:"Could not read subtitles");}}}/></label>
        <textarea aria-label="Reviewed subtitle timestamps" rows={9} maxLength={6000} value={production.srt} onChange={e=>setProduction(p=>({...p,srt:e.target.value}))}/>
      </>:<label><input type="checkbox" checked={production.brandEndCard} onChange={e=>setProduction(p=>({...p,brandEndCard:e.target.checked}))}/> Add product name to CTA overlay</label>}
      <label>Optional owned / licensed background music<input type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/webm" onChange={e=>{setMusic(e.target.files?.[0]??null);setProduction(p=>({...p,musicRights:false}));}}/></label>
      {music&&<><p>{music.name} <button onClick={()=>{setMusic(null);setProduction(p=>({...p,musicRights:false}));}}>Remove music</button></p><label><input type="checkbox" checked={production.musicRights} onChange={e=>setProduction(p=>({...p,musicRights:e.target.checked}))}/> I have permission to use this music on the intended social platforms.</label></>}
      <p className="muted small">Music is looped, faded and ducked under narration. Native clip audio stays muted.</p>
    </fieldset>
    <button disabled={locked||coverBusy||!rights||!assets.some(a=>a.role==="hook"&&a.file.type.startsWith("image/"))} onClick={()=>void createCover()}>Download local reel cover (PNG)</button>
    <p className="muted small">Uses the selected hook image and planned headline; no AI call or upload.</p>
    <label style={{display:"grid",gap:5}}>Optional owned narration (MP3, WAV, M4A, WebM)
      <input type="file" disabled={busy||externalBusy||!!attempt} accept="audio/mpeg,audio/wav,audio/mp4,audio/webm" onChange={e=>{setVoice(e.target.files?.[0]??null);setVoiceRights(false);setConfirmed(false);}}/>
    </label>
    {voice&&<><p>{voice.name} <button disabled={busy||externalBusy||!!attempt} onClick={()=>{setVoice(null);setVoiceRights(false);setConfirmed(false);}}>Remove</button></p>
      <label><input type="checkbox" disabled={busy||externalBusy||!!attempt} checked={voiceRights} onChange={e=>setVoiceRights(e.target.checked)}/> I own or have permission to use this recording.</label></>}
    <p className="muted small">Without narration or music the export is silent. Existing render worker has no app AI credit charge; hosting, storage and bandwidth may have costs. No provider rates are inferred.</p>
    {validation&&<p role="alert">{validation}</p>}
    <label style={{display:"block"}}><input type="checkbox" disabled={busy||externalBusy||!!attempt||stale} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirm the inputs, caption timing (if selected), audio rights and want to upload and queue this draft render.</label>
    <button className="primary" disabled={busy||externalBusy||!!attempt||stale||!valid||!confirmed||!availability?.available} onClick={()=>void submit()}>{busy?"Working…":"Upload and queue render"}</button>
    {attempt&&<p className="muted small" style={{overflowWrap:"anywhere"}}>Attempt: {attempt} <button disabled={busy||externalBusy} onClick={()=>void refresh()}>Check status</button></p>}
    {message&&<p role="status">{message}</p>}
    {status&&<p>{status.status} · {Math.round(status.progress*100)}% {status.url&&<a href={status.url} target="_blank" rel="noopener noreferrer">Open verified MP4</a>}</p>}
  </div>;
}
function RenderQuality({metadata}:{metadata:unknown}){
  if(!metadata||typeof metadata!=="object")return null;
  const m=metadata as {width?:number;height?:number;fps?:number;duration?:number;codec?:string;audio?:string|null;bytes?:number;quality?:{peakDbfs?:number|null;blackIntervals?:number;freezeCandidates?:number;timedCaptionBoundsChecked?:boolean}};
  if(typeof m.width!=="number"||typeof m.height!=="number"||typeof m.duration!=="number")return null;
  const q=m.quality;
  return <div style={{border:"1px solid var(--border,#7775)",padding:12,margin:"10px 0"}}>
    <h3>Technical render check</h3>
    <p>{m.width} × {m.height} · {m.fps??"?"} FPS · {m.duration.toFixed(2)} seconds · {m.codec??"video"} / {m.audio??"silent"}{typeof m.bytes==="number"?" · "+(m.bytes/1048576).toFixed(2)+" MiB":""}</p>
    {q&&<ul>
      {typeof q.peakDbfs==="number"&&<li>Audio peak: {q.peakDbfs} dBFS</li>}
      {typeof q.blackIntervals==="number"&&<li>Black intervals detected: {q.blackIntervals}</li>}
      {typeof q.freezeCandidates==="number"&&<li>Still/freeze candidates: {q.freezeCandidates} (intentional stills may count)</li>}
      <li>{q.timedCaptionBoundsChecked===true?"Worker checked caption timeline bounds":"Timed-caption bounds check not reported (older worker or storyboard mode)"}</li>
    </ul>}
    <p className="muted small">Technical checks do not verify speech-level alignment, branding, visual claims or publishing approval.</p>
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
  return <section className="card"><header><h2><Icon name="history" size={16} />Marketing render history</h2><button disabled={busy} onClick={()=>void load()}><Icon name="refresh" size={15} />Refresh</button></header>
    {error&&<p role="alert" className="alert">{error}</p>}
    {!jobs.length&&<p className="muted small">{busy?"Loading…":"No recent owned marketing jobs found."}</p>}
    {jobs.map(j=><div key={j.id} style={{marginBottom:12,overflowWrap:"anywhere"}}><b>{j.status}</b> · {Math.round(j.progress*100)}% · {j.createdAt}<div className="muted small">{j.projectId}</div>
      <div className="controls"><button disabled={busy} onClick={()=>void control(j.projectId,"render-status")}>Status / output</button>
      {["queued","preparing_assets","rendering","encoding","validating","uploading"].includes(j.status)&&<button disabled={busy} onClick={()=>{if(window.confirm("Cancel this render job?"))void control(j.projectId,"render-cancel");}}>Cancel</button>}
      {["failed","cancelled"].includes(j.status)&&<button disabled={busy} onClick={()=>{if(window.confirm("Retry the same saved inputs?"))void control(j.projectId,"render-retry");}}>Retry same job</button>}</div></div>)}
    {detail&&<div><b>{detail.status}</b> · {detail.projectId}{detail.url&&<><video controls preload="metadata" playsInline src={detail.url} style={{width:"100%",maxWidth:360,maxHeight:480,background:"#101018"}}/><p><a href={detail.url} target="_blank" rel="noopener noreferrer">Open completed MP4 (short-lived link)</a></p></>}
      <RenderQuality metadata={detail.metadata}/>
      {detail.metadata!=null&&<pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(detail.metadata,null,2)}</pre>}
      <p className="muted small">Worker metadata is technical evidence, not final human review or publishing approval.</p></div>}
  </section>;
}
