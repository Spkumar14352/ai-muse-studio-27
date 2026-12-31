import { useEffect, useRef, useState } from "react";
import { METRICS, summarizeAnalytics, type AnalyticsRow, type Metric } from "./marketing-performance";
import { PRODUCTS } from "./marketing-profile";
import type { Channel } from "./campaign-intelligence";
import { Icon, PlatformIcon } from "./icons";
type Api=<T>(body:Record<string,unknown>,signal?:AbortSignal)=>Promise<T>;
const LABEL:Record<Channel,string>={youtube_shorts:"YouTube",instagram_reels:"Instagram",facebook_reels:"Facebook"};
const EMPTY=()=>Object.fromEntries(METRICS.map(k=>[k,""])) as Record<Metric,string>;
const fmt=(n:number|null)=>n===null?"Not reported":n.toLocaleString("en-IN");
const ist=(iso:string)=>new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}).format(new Date(iso))+" IST";
export function MarketingAnalytics({api,scope}:{api:Api;scope:string}){
 const [days,setDays]=useState(90),[product,setProduct]=useState(scope);
 useEffect(()=>{setProduct(scope);setSelected("");},[scope]);
 const [rows,setRows]=useState<AnalyticsRow[]>([]),[truncated,setTruncated]=useState(false),[loading,setLoading]=useState(true);
 const [reload,setReload]=useState(0),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const [selected,setSelected]=useState(""),[channel,setChannel]=useState<Channel>("youtube_shorts"),[url,setUrl]=useState(""),[observed,setObserved]=useState(""),[counts,setCounts]=useState(EMPTY),[attested,setAttested]=useState(false);
 const lock=useRef(false);
 const row=rows.find(r=>r.id===selected),snapshot=row?.performance?.entries.find(e=>e.channel===channel);
 useEffect(()=>{
  const c=new AbortController();setLoading(true);setFailed(false);setRows([]);setSelected("");setAttested(false);
  void api<{rows:AnalyticsRow[];truncated:boolean}>({action:"analytics-list",days},c.signal).then(r=>{if(!c.signal.aborted){setRows(r.rows);setTruncated(r.truncated);}})
   .catch(e=>{if(!c.signal.aborted){setFailed(true);setMessage(e instanceof Error?e.message:"Analytics unavailable");}})
   .finally(()=>{if(!c.signal.aborted)setLoading(false);});
  return()=>c.abort();
 },[api,days,reload]);
 const visible=rows.filter(r=>product==="all"||(product==="unassigned"?r.productKey===null:r.productKey===product));
 const summary=summarizeAnalytics(visible,rows);
 function loadForm(r:AnalyticsRow|undefined,c:Channel){
  setChannel(c);setAttested(false);setObserved("");
  const e=r?.performance?.entries.find(e=>e.channel===c);
  setUrl(e?.url??"");setCounts(e?Object.fromEntries(METRICS.map(k=>[k,e.counts[k]===null?"":String(e.counts[k])])) as Record<Metric,string>:EMPTY());
 }
 function select(id:string){setSelected(id);const r=rows.find(x=>x.id===id);loadForm(r,r?.channels[0]??r?.performance?.entries[0]?.channel??"youtube_shorts");}
 async function save(remove:boolean){
  if(!row||lock.current||(!remove&&(!attested||!url.trim())))return;
  if(remove&&!window.confirm("Remove this manually reported snapshot from analytics?"))return;
  lock.current=true;setBusy(true);setMessage("");
  try{
   const parsed=remove?null:Object.fromEntries(METRICS.map(k=>{const v=counts[k].trim();if(v&&!/^\d+$/.test(v))throw new Error("Use nonnegative whole numbers or leave blank");return [k,v?Number(v):null];}));
   await api({action:remove?"analytics-remove":"analytics-record",jobId:row.id,expectedReviewRevision:row.reviewRevision,expectedPerformanceRevision:row.performance?.revision??0,channel,
    ...(remove?{}:{snapshot:{channel,url,observedAt:observed?new Date(observed).toISOString():null,counts:parsed,attested}})});
   setMessage(remove?"Reported snapshot removed":"Manual snapshot saved. No platform API or posting was used.");setReload(n=>n+1);
  }catch(e){setMessage(e instanceof Error?e.message:"Metrics request failed");}
  finally{lock.current=false;setBusy(false);}
 }
 const candidates=visible.filter(r=>!r.invalid&&(r.approvalStatus==="approved"||!!r.performance?.entries.length));
 return <section className="card">
  <header><div><h2><Icon name="analytics" size={16} />Marketing analytics</h2><p className="muted small">Completed HQ reels · Workflow progress and manually reported external performance.</p></div><button disabled={loading||busy} onClick={()=>{setMessage("");setReload(n=>n+1);}}>Refresh</button></header>
  <div className="controls"><label>Completed in last <select value={days} disabled={busy} onChange={e=>setDays(Number(e.target.value))}><option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>180 days</option></select></label>
    <label>Product <select value={product} disabled={busy} onChange={e=>{setProduct(e.target.value);setSelected("");}}><option value="all">All products</option>{Object.entries(PRODUCTS).map(([k,v])=><option key={k} value={k}>{v}</option>)}<option value="unassigned">Unassigned / no review</option></select></label></div>
  {message&&<p className="alert" role="status">{message}</p>}
  {loading?<p>Loading analytics…</p>:failed?<p>Analytics unavailable. Refresh before using results.</p>:<>
   {truncated&&<p role="alert">Limited to the latest 300 completed jobs; totals and duplicate checks are not full-history.</p>}
   <h3>Workflow activity</h3>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(128px,1fr))",gap:8}}>
    {Object.entries({Completed:summary.operational.completed,"Currently approved":summary.operational.approved,"Queued dry-runs":summary.operational.queued,"Simulated dry-runs":summary.operational.simulated,"Blocked dry-runs":summary.operational.blocked,"Automatic opt-ins":summary.operational.automatic,"Stale approvals":summary.operational.stale,"Invalid records":summary.operational.invalid,"Recorded attempts":summary.operational.attempts}).map(([label,n])=><div key={label} style={{border:"1px solid var(--border,#7775)",padding:10,borderRadius:8}}><div className="muted small">{label}</div><strong style={{fontSize:22}}>{n}</strong></div>)}
   </div>
   <p className="muted small">Current protected records, not posts, views or revenue. Automatic opt-in is not proof of a running scheduler.</p>
   <h3>Reported external performance</h3><p className="muted small">Latest cumulative snapshots for posts manually reported as published outside this queue. Not live provider analytics or unique audience totals.</p>
   {summary.duplicatePostKeys>0&&<p role="alert">{summary.duplicatePostKeys} duplicated post ID(s) excluded from platform totals across the loaded cohort.</p>}
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(230px,1fr))",gap:12}}>
   {summary.platform.map(p=><div key={p.channel} style={{border:"1px solid var(--border,#7775)",borderRadius:8,padding:12}}><h4 className="with-icon"><PlatformIcon of={p.channel} />{LABEL[p.channel]}</h4><p className="muted small">{p.posts} unique reported posts</p>
    {METRICS.map(k=><div key={k} style={{display:"flex",justifyContent:"space-between",gap:8,marginBlock:5}}><span style={{textTransform:"capitalize"}}>{k}</span><b>{fmt(p.counts[k].value)}{p.counts[k].coverage>0&&<span className="muted small"> ({p.counts[k].coverage}/{p.posts})</span>}</b></div>)}
    <p className="small">Interactions per 100 views: <b>{p.interactionsPerView===null?"Not reported":p.interactionsPerView.toFixed(2)}</b>{p.rateCoverage>0?" · "+p.rateCoverage+" complete posts":""}</p></div>)}
   </div>
   <p className="muted small">Rate = (likes + comments + shares) / views × 100, only for posts with all four metrics and positive views. Platform definitions may differ.</p>
   <fieldset disabled={busy} style={{display:"grid",gap:8,border:"1px solid var(--border,#7775)",padding:12,minWidth:0}}><legend>Report external post metrics</legend>
    <p className="muted small">Enter observed values from your official social dashboard for the actual external post, not simulated or forecast numbers.</p>
    <label>Reel <select value={selected} onChange={e=>select(e.target.value)}><option value="">Select approved reel</option>{candidates.map(r=><option key={r.id} value={r.id}>{r.productKey?PRODUCTS[r.productKey]:"Reel"} · {r.id.slice(0,8)} · {ist(r.completedAt)}</option>)}</select></label>
    {row&&<>
      <label>Platform <select value={channel} onChange={e=>loadForm(row,e.target.value as Channel)}>{[...new Set([...row.channels,...(row.performance?.entries.map(e=>e.channel)??[])])].map(c=><option key={c} value={c}>{LABEL[c]}</option>)}</select></label>
      {snapshot&&<p className="small">Last observed: {ist(snapshot.observedAt)} · <a href={snapshot.url} target="_blank" rel="noopener noreferrer">Reported post</a></p>}
      <label>Public post URL <input type="url" maxLength={500} value={url} onChange={e=>{setUrl(e.target.value);setAttested(false);}} placeholder="https://…"/></label>
      <label>Observation time (local, optional) <input type="datetime-local" value={observed} onChange={e=>{setObserved(e.target.value);setAttested(false);}}/></label>
      <p className="muted small">Blank time records server time. Blank metrics are unknown; type 0 only if observed as zero.</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8}}>{METRICS.map(k=><label key={k} style={{textTransform:"capitalize"}}>{k}<input inputMode="numeric" value={counts[k]} maxLength={13} onChange={e=>{setCounts(p=>({...p,[k]:e.target.value}));setAttested(false);}} placeholder="Unknown"/></label>)}</div>
      <label><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)}/> I confirm this is the actual external post for this reel and the metrics are observed, not estimates.</label>
      <div className="controls"><button className="primary" disabled={busy||row.approvalStatus!=="approved"||!row.channels.includes(channel)||!attested||!url.trim()} onClick={()=>void save(false)}>Save reported snapshot</button>{snapshot&&<button disabled={busy} onClick={()=>void save(true)}>Remove snapshot</button>}</div>
    </>}
   </fieldset>
  </>}
 </section>;
}
