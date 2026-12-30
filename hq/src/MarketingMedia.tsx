import { useRef, useState } from "react";
import { supabase } from "./supabase";
import type { Creative, Role } from "./creative-orchestration";
import type { MediaRole, MediaTask } from "./marketing-media";

type Quote={enabled:boolean;selection:string;tasks:(MediaTask&{credits:number})[]};
type Asset={requestId:string;role:MediaRole;selection:string;state:string;url?:string;mime?:string};
const API=((import.meta.env.VITE_CF_API_URL as string|undefined)??"https://creatorflowai.prodxstore.com").replace(/\/+$/,"");
async function call<T>(body:Record<string,unknown>):Promise<T>{
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new Error("Sign in again");
  const response=await fetch(API+"/api/hq/marketing",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({})) as T&{ok?:boolean;error?:string};
  if(!response.ok||!result.ok)throw new Error(result.error??"AI media request failed");
  return result;
}
export function MarketingMedia({plan,start,day,stale,disabled,onImage,onVoice,onBusy}:{plan:Creative;start:string;day:number;stale:boolean;disabled:boolean;onImage:(role:Role,file:File)=>void;onVoice:(file:File)=>void;onBusy:(busy:boolean)=>void}){
  const [quote,setQuote]=useState<Quote|null>(null);
  const [attempts,setAttempts]=useState<Partial<Record<MediaRole,string>>>({});
  const [assets,setAssets]=useState<Partial<Record<MediaRole,Asset>>>({});
  const [recoveryId,setRecoveryId]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const input={kitId:plan.kitId,revision:plan.briefRevision,start,day,duration:plan.durationSec,hookId:plan.selectedHook.id,fact:plan.selectedFact,channels:plan.channels};
  const run=async(fn:()=>Promise<void>,blockParent=true)=>{
    if(lock.current||disabled||stale)return;
    lock.current=true;setBusy(true);if(blockParent)onBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Request failed");}
    finally{lock.current=false;setBusy(false);if(blockParent)onBusy(false);}
  };
  const collect=(a:Asset)=>{
    if(a.selection!==quote?.selection)throw new Error("Asset belongs to a different creative selection");
    setAssets(v=>({...v,[a.role]:a}));setAttempts(v=>({...v,[a.role]:a.requestId}));
  };
  const generate=(task:Quote["tasks"][number])=>{
    if(!quote?.enabled||attempts[task.role]||busy||lock.current||disabled||stale)return;
    if(!window.confirm("Generate "+task.role+" for "+task.credits+" nominal app credits? Existing plan and credit checks apply. This may incur provider charges."))return;
    void run(async()=>{
      const id=crypto.randomUUID();
      setAttempts(v=>({...v,[task.role]:id}));setRecoveryId(id);
      const result=await call<{asset:Asset;message?:string}>({action:"media-generate",...input,requestId:id,role:task.role,credits:task.credits,selection:quote.selection,confirmed:true});
      collect(result.asset);if(result.message)setMessage(result.message);
    });
  };
  const status=(id:string)=>void run(async()=>{const r=await call<{asset:Asset}>({action:"media-status",requestId:id});collect(r.asset);});
  const useAsset=(asset:Asset)=>void run(async()=>{
    if(!asset.url||!asset.mime||asset.state!=="ready"||asset.selection!==quote?.selection)return;
    const response=await fetch(asset.url);
    if(!response.ok)throw new Error("Asset link expired; check status to refresh");
    const blob=await response.blob();
    if(blob.type!==asset.mime||blob.size===0||blob.size>20*1024*1024)throw new Error("Invalid asset");
    const file=new File([blob],asset.role+"."+(({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp","audio/mpeg":"mp3" } as Record<string,string>)[asset.mime]??"bin"),{type:asset.mime});
    if(asset.role==="narration")onVoice(file);else onImage(asset.role,file);
    setMessage("Asset selected. Review it and confirm usage rights before rendering.");
  });
  return <div style={{borderTop:"1px solid var(--border, #7775)",marginTop:16,paddingTop:12}}>
    <h3>AI media assistant</h3>
    <p className="muted small">Optional illustrative stills and full-script narration. Real product screenshots, branding and CTA remain yours. No auto generation or publishing.</p>
    <button disabled={busy||disabled||stale} onClick={()=>void run(async()=>{setQuote(await call<Quote>({action:"media-quote",...input}));})}>Check availability and credit quote</button>
    {quote&&<>
      <p className="muted small">{quote.enabled?"Generation enabled":"Generation disabled or not configured"} · Quote is nominal; account credit rules apply. Review every generated asset.</p>
      {!quote.tasks.some(t=>t.role==="narration")&&<p>Narration exceeds the existing 800-character limit. Upload a full recording instead.</p>}
      {quote.tasks.map(t=>{const asset=assets[t.role],id=attempts[t.role];return <div key={t.role} style={{borderTop:"1px solid var(--border,#7775)",padding:"10px 0"}}>
        <p><b>{t.role}</b> · {t.credits} credits · {t.kind==="voice"?t.language+" voice":"9:16 image"}</p>
        <details><summary>Review generation input</summary><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{t.text}</p></details>
        <button disabled={!quote.enabled||!!id||busy||disabled||stale} onClick={()=>generate(t)}>Confirm and generate</button>
        {id&&<p className="muted small" style={{overflowWrap:"anywhere"}}>Attempt {id} · {asset?.state??"unconfirmed"} <button disabled={busy||disabled||stale} onClick={()=>status(id)}>Check status</button></p>}
        {asset?.url&&asset.state==="ready"&&<div>{t.kind==="voice"?<audio controls preload="metadata" src={asset.url}/>:<img src={asset.url} alt={"AI illustration for "+t.role} style={{maxWidth:160,maxHeight:240,objectFit:"contain"}}/>}<div><a href={asset.url} target="_blank" rel="noopener noreferrer">Open asset</a> <button disabled={busy||disabled||stale} onClick={()=>useAsset(asset)}>Use in draft</button></div></div>}
      </div>;})}
      <label style={{display:"grid",gap:4}}>Recover an existing generation (same creative)<input value={recoveryId} onChange={e=>setRecoveryId(e.target.value)} placeholder="Generation request ID"/></label>
      <button disabled={busy||disabled||stale||!recoveryId.trim()} onClick={()=>status(recoveryId.trim())}>Recover status</button>
    </>}
    {message&&<p role="status">{message}</p>}
    <p className="muted small">Save the attempt ID. An interrupted request may already have incurred charges. Check status and credit history rather than repeating it.</p>
  </div>;
}
