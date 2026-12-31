import { useEffect, useRef, useState } from "react";
import { MarketingAcceptance } from "./MarketingAcceptance";
import { supabase } from "./supabase";
import { EMPTY_CHECKS, REVIEW_CHECKS, checksComplete, parsePacket, type Binding, type Checks, type Packet, type Review } from "./marketing-approval";
import { PRODUCTS } from "./marketing-profile";
import type { Channel } from "./campaign-intelligence";
import { Icon } from "./icons";

const API=((import.meta.env.VITE_CF_API_URL as string|undefined)??"https://creatorflowai.prodxstore.com").replace(/\/+$/,"");
const LABELS:Record<Channel,string>={youtube_shorts:"YouTube Shorts",instagram_reels:"Instagram Reels",facebook_reels:"Facebook Reels"};
type Item={id:string;projectId:string;completedAt:string;status:string;revision:number;productKey?:keyof typeof PRODUCTS;scheduledAt:string|null;channels:Channel[]};
type Detail={jobId:string;completedAt:string;metadata:Record<string,unknown>;review:Review|null;source:{binding:Binding;suggestions:Packet;summary:{product:string;release:string;language:string;selectedFact:string;cta:string;destination:string;theme:string;calendarDate:string}}|null;blocker:string;url?:string};
async function api<T>(body:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
  const {data}=await supabase.auth.getSession();if(!data.session)throw new Error("Sign in again.");
  const r=await fetch(API+"/api/hq/marketing",{method:"POST",signal,headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify(body)});
  const result=await r.json().catch(()=>({})) as T&{ok?:boolean;error?:string};
  if(!r.ok||!result.ok)throw new Error(result.error??"Review request failed");
  return result;
}
const localInput=(iso:string|null)=>{if(!iso)return "";const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const statusLabel=(s:string)=>s.replaceAll("_"," ");
export function MarketingApproval(){
  const [items,setItems]=useState<Item[]>([]);
  const [detail,setDetail]=useState<Detail|null>(null);
  const [selected,setSelected]=useState("");
  const [packet,setPacket]=useState<Packet>({platforms:[],scheduledAt:null});
  const [tags,setTags]=useState<Partial<Record<Channel,string>>>({});
  const [schedule,setSchedule]=useState("");
  const [checks,setChecks]=useState<Checks>({...EMPTY_CHECKS});
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [filter,setFilter]=useState("all");
  const [dirty,setDirty]=useState(false);
  const [reload,setReload]=useState(0);
  const locked=useRef(false);
  useEffect(()=>{
    const c=new AbortController();
    void api<{items:Item[]}>({action:"approval-list"},c.signal).then(r=>{if(!c.signal.aborted)setItems(r.items);}).catch(e=>{if(!c.signal.aborted)setMessage(e instanceof Error?e.message:"Review queue unavailable");});
    return ()=>c.abort();
  },[reload]);
  const applyDetail=(d:Detail)=>{
    setDetail(d);const p=d.review?.packet??d.source?.suggestions??{platforms:[],scheduledAt:null};
    setPacket(p);setSchedule(localInput(p.scheduledAt));setTags(Object.fromEntries(p.platforms.map(x=>[x.channel,x.hashtags.join(" ")])));
    setChecks({...EMPTY_CHECKS});setNote("");setDirty(false);
  };
  const run=async(fn:()=>Promise<void>)=>{
    if(locked.current)return;locked.current=true;setBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"Request failed");}
    finally{locked.current=false;setBusy(false);}
  };
  const load=(id:string)=>{if(!id||busy||dirty&&!window.confirm("Discard unsaved copy changes?"))return;void run(async()=>{const d=await api<Detail>({action:"approval-detail",jobId:id});setSelected(id);applyDetail(d);});};
  const updateCopy=(channel:Channel,patch:{title?:string;caption?:string})=>{setPacket(p=>({...p,platforms:p.platforms.map(x=>x.channel===channel?{...x,...patch}:x)}));setDirty(true);setChecks({...EMPTY_CHECKS});};
  const toggle=(channel:Channel,on:boolean)=>{
    const suggested=detail?.source?.suggestions.platforms.find(p=>p.channel===channel);
    if(on&&!suggested)return;
    setPacket(p=>({...p,platforms:on?[...p.platforms,suggested!]:p.platforms.filter(x=>x.channel!==channel)}));setDirty(true);setChecks({...EMPTY_CHECKS});
  };
  const current=detail?.review;
  const status=current?.status??"unreviewed";
  const canEdit=!!detail?.source&&!detail.blocker&&status!=="approved";
  const save=()=>void run(async()=>{
    if(!detail?.source||!canEdit)return;
    const approvedPacket=parsePacket({platforms:packet.platforms.map(p=>({...p,hashtags:(tags[p.channel]??"").trim().split(/\s+/).filter(Boolean)})),scheduledAt:schedule?new Date(schedule).toISOString():null},detail.source.binding.allowedChannels,Date.now());
    const r=await api<{review:Review}>({action:"approval-submit",jobId:detail.jobId,expectedRevision:current?.revision??0,packet:approvedPacket});
    applyDetail({...detail,review:r.review});setReload(n=>n+1);setMessage("Packet saved for review. No publishing is configured.");
  });
  const decide=(action:"approval-approve"|"approval-request-changes"|"approval-reject"|"approval-revoke")=>{
    if(!detail||!current||dirty||busy)return;
    if(action==="approval-approve"&&(!checksComplete(checks)||detail.blocker||!window.confirm("Approve this exact rendered video and saved platform copy? No social posting will occur.")))return;
    if(action!=="approval-approve"&&(!note.trim()||!window.confirm("Confirm this review decision?")))return;
    void run(async()=>{
      const r=await api<{review:Review}>({action,jobId:detail.jobId,expectedRevision:current.revision,checks,note});
      applyDetail({...detail,review:r.review});setReload(n=>n+1);setMessage("Review decision saved. Nothing has been published.");
    });
  };
  const visible=items.filter(i=>filter==="all"||i.status===filter);
  const planned=items.filter(i=>i.status==="approved"&&i.scheduledAt).sort((a,b)=>a.scheduledAt!.localeCompare(b.scheduledAt!));
  return <section className="card">
    <header><div><h2><Icon name="approve" size={16} />Reel approvals</h2><p className="muted small">Review completed owned renders, save platform copy, approve a specific output, or request changes. No publishing from approval; the optional live check is read-only.</p></div><button disabled={busy} onClick={()=>setReload(n=>n+1)}>Refresh queue</button></header>
    <div className="controls"><label>Filter <select value={filter} onChange={e=>setFilter(e.target.value)}>{["all","unreviewed","pending_review","approved","changes_requested","rejected","revoked","invalid"].map(s=><option key={s} value={s}>{statusLabel(s)}</option>)}</select></label></div>
    <p className="muted small">Showing recent completed renders (up to 50). {items.filter(i=>i.status==="pending_review").length} pending · {items.filter(i=>i.status==="approved").length} approved</p>
    {!visible.length&&<p className="muted small">No completed renders match this filter.</p>}
    {visible.map(item=><div key={item.id} style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:10,borderTop:"1px solid var(--border,#7775)",padding:"10px 0"}}><div style={{flex:"1 1 180px",overflowWrap:"anywhere"}}><b>{item.productKey?PRODUCTS[item.productKey]:"Rendered reel"}</b> · <span className="badge">{statusLabel(item.status)}</span><div className="muted small">{new Date(item.completedAt).toLocaleString()} · {item.id.slice(0,8)}</div></div><button disabled={busy} onClick={()=>load(item.id)}>{selected===item.id?"Reload review":"Review reel"}</button></div>)}
    {message&&<p role="status" className="alert">{message}</p>}
    {detail&&<div style={{borderTop:"1px solid var(--border,#7775)",marginTop:12,paddingTop:12}}>
      <h3>Review · {statusLabel(status)} · revision {current?.revision??0}</h3>
      {detail.blocker&&<p role="alert" className="alert">{detail.blocker}. New approval is blocked.</p>}
      <div style={{display:"flex",flexWrap:"wrap",gap:16}}>
        {detail.url?<video key={detail.jobId} controls playsInline preload="metadata" src={detail.url} style={{width:"min(100%,260px)",maxHeight:450,background:"#101018",borderRadius:8}}/>:<p>No preview available.</p>}
        <div style={{flex:"1 1 240px",minWidth:0}}>
          {detail.source&&<div><b>{detail.source.summary.product}</b> · {detail.source.summary.release}<p>{detail.source.summary.selectedFact}</p><p>CTA: {detail.source.summary.cta}</p><p style={{overflowWrap:"anywhere"}}>{detail.source.summary.destination}</p></div>}
          <p className="muted small">{String(detail.metadata.width??"?")} × {String(detail.metadata.height??"?")} · {String(detail.metadata.duration??"?")}s · {String(detail.metadata.fps??"?")} FPS</p>
          {detail.url&&<a href={detail.url} target="_blank" rel="noopener noreferrer">Open exact MP4</a>}
          <p className="muted small">Preview links expire. Reload review to refresh the link. Technical metadata is not a publishing approval.</p>
        </div>
      </div>
      <MarketingAcceptance key={detail.jobId + ":" + (current?.revision??0)} jobId={detail.jobId} api={api} disabled={busy||dirty} channels={current?.packet.platforms.map(p=>p.channel)??[]} />
      <fieldset disabled={busy||!canEdit} style={{border:"1px solid var(--border,#7775)",padding:12,margin:"12px 0",minWidth:0,display:"grid",gap:10}}>
        <legend>Platform publishing packet</legend>
        <p className="muted small">Select targets and edit copy. Titles are internal labels where a platform does not support titles.</p>
        {(detail.source?.binding.allowedChannels??current?.binding.allowedChannels??[]).map(channel=>{
          const p=packet.platforms.find(x=>x.channel===channel);
          return <div key={channel} style={{display:"grid",gap:5,borderTop:"1px solid var(--border,#7775)",paddingTop:8}}>
            <label><input type="checkbox" checked={!!p} onChange={e=>toggle(channel,e.target.checked)}/> <b>{LABELS[channel]}</b></label>
            {p&&<>
              <label>Title<input value={p.title} maxLength={100} onChange={e=>updateCopy(channel,{title:e.target.value})}/></label>
              <label>Caption<textarea rows={4} maxLength={1800} value={p.caption} onChange={e=>updateCopy(channel,{caption:e.target.value})}/></label>
              <label>Hashtags (separate with spaces)<input maxLength={700} value={tags[channel]??""} onChange={e=>{setTags(v=>({...v,[channel]:e.target.value}));setDirty(true);setChecks({...EMPTY_CHECKS});}} placeholder="#ProdX"/></label>
            </>}
          </div>;
        })}
        <label>Optional planned publishing time (browser local time)<input type="datetime-local" value={schedule} onChange={e=>{setSchedule(e.target.value);setDirty(true);setChecks({...EMPTY_CHECKS});}}/></label>
        <p className="muted small">This date is an intent only; it does not trigger publishing. The dry-run queue displays the approved time in IST.</p>
        <button className="primary" disabled={!packet.platforms.length||busy} onClick={save}>{current?.status==="pending_review"?"Save new review revision":"Submit for review"}</button>
      </fieldset>
      {current?.status==="pending_review"&&<>
        <h3>Final approval checklist</h3>
        {dirty&&<p role="alert">Save modified copy before approving. Only the saved revision can be approved.</p>}
        {Object.entries(REVIEW_CHECKS).map(([key,label])=><label key={key} style={{display:"block",marginBottom:8}}><input type="checkbox" disabled={busy||dirty||!!detail.blocker} checked={checks[key as keyof Checks]} onChange={e=>setChecks(c=>({...c,[key]:e.target.checked}))}/> {label}</label>)}
        <label>Revision/rejection reason<textarea rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <div className="controls"><button className="primary" disabled={busy||dirty||!!detail.blocker||!checksComplete(checks)} onClick={()=>decide("approval-approve")}>Approve exact reel and copy</button><button disabled={busy||dirty||!note.trim()} onClick={()=>decide("approval-request-changes")}>Request changes</button><button disabled={busy||dirty||!note.trim()} onClick={()=>decide("approval-reject")}>Reject</button></div>
      </>}
      {current?.status==="approved"&&<><p className="badge">Approved for future publishing integration · not published</p><label>Revocation reason<textarea rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label><button disabled={busy||!note.trim()} onClick={()=>decide("approval-revoke")}>Revoke approval</button></>}
      {current&&<><h3>Review history</h3><ul>{[...current.history].reverse().map(e=><li key={e.revision} style={{marginBottom:6}}><b>Revision {e.revision} · {statusLabel(e.action)}</b> · {new Date(e.at).toLocaleString()}{e.note?" · "+e.note:""}{e.packet&&<details><summary>Saved publishing packet ({e.packet.platforms.length} platforms)</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(e.packet,null,2)}</pre></details>}</li>)}</ul></>}
    </div>}
    <h3>Approved publishing calendar</h3>
    <p className="muted small">Saved approval intents only. Revalidate the current brief and output before any future publishing. Dry-run records are managed in Publishing queue; no real scheduled posts are created.</p>
    {!planned.length&&<p className="muted small">No approved scheduled reels in the recent queue.</p>}
    {planned.map(i=><p key={i.id}><b>{new Date(i.scheduledAt!).toLocaleString()}</b> · {i.productKey?PRODUCTS[i.productKey]:"Reel"} · {i.channels.map(c=>LABELS[c]).join(", ")}{Date.parse(i.scheduledAt!)<Date.now()?" · past intent":""}</p>)}
  </section>;
}

