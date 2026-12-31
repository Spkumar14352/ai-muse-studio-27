import { APPROVAL_CHANNELS } from "./marketing-approval.ts";
import type { Channel } from "./campaign-intelligence";
import type { ProductKey } from "./marketing-profile";

export const METRICS=["views","likes","comments","shares","clicks"] as const;
export type Metric=typeof METRICS[number];
export type Counts=Record<Metric,number|null>;
export type Snapshot={channel:Channel;postKey:string;url:string;observedAt:string;recordedAt:string;approvalRevision:number;counts:Counts;source:"manual"};
export type PerformanceRecord={schema:1;revision:number;entries:Snapshot[];history:{revision:number;at:string;action:"record"|"remove";channel:Channel;snapshot:Snapshot}[]};
export type AnalyticsRow={id:string;completedAt:string;productKey:ProductKey|null;approvalStatus:string;reviewRevision:number;channels:Channel[];dryRunStatus:string;automatic:boolean;attempts:number;performance:Pick<PerformanceRecord,"revision"|"entries">|null;invalid:boolean};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function canonicalPost(channel:Channel,input:unknown):{url:string;postKey:string}{
  if(typeof input!=="string"||input.length>500)throw new Error("Enter an official public post URL");
  const u=new URL(input.trim());
  if(u.protocol!=="https:"||u.username||u.password||u.port)throw new Error("Use an HTTPS public post URL");
  const host=u.hostname.toLowerCase(),parts=u.pathname.split("/").filter(Boolean);
  let id="",url="";
  if(channel==="youtube_shorts"){
    if(host==="youtu.be"&&parts.length===1)id=parts[0];
    else if(["youtube.com","www.youtube.com","m.youtube.com"].includes(host)){
      if(parts.length===2&&parts[0]==="shorts")id=parts[1];
      else if(parts.length===1&&parts[0]==="watch")id=u.searchParams.get("v")??"";
    }
    if(!/^[A-Za-z0-9_-]{11}$/.test(id))throw new Error("Use a YouTube video or Shorts URL");
    url="https://www.youtube.com/watch?v="+id;
  }else if(channel==="instagram_reels"){
    if(["instagram.com","www.instagram.com"].includes(host)&&parts.length===2&&["reel","p"].includes(parts[0]))id=parts[1];
    if(!/^[A-Za-z0-9_-]{5,40}$/.test(id))throw new Error("Use a direct Instagram Reel or post URL");
    url="https://www.instagram.com/"+parts[0]+"/"+id+"/";
  }else if(channel==="facebook_reels"){
    if(["facebook.com","www.facebook.com","m.facebook.com"].includes(host)){
      if(parts.length===2&&parts[0]==="reel")id=parts[1];
      else if(parts.length===1&&parts[0]==="watch")id=u.searchParams.get("v")??"";
    }
    if(!/^\d{5,30}$/.test(id))throw new Error("Use a direct Facebook Reel or watch URL");
    url=parts[0]==="watch"?"https://www.facebook.com/watch/?v="+id:"https://www.facebook.com/reel/"+id;
  }else throw new Error("Unsupported platform");
  return {url,postKey:channel+":"+id};
}
export function parseCounts(input:unknown):Counts{
  const c=obj(input);
  if(Object.keys(c).length!==METRICS.length||!METRICS.every(k=>Object.hasOwn(c,k)))throw new Error("Incomplete metric fields");
  const result={} as Counts;
  for(const k of METRICS){
    const v=c[k];
    if(v!==null&&(!Number.isSafeInteger(v)||Number(v)<0||Number(v)>1_000_000_000_000))throw new Error("Metrics must be blank or nonnegative whole numbers");
    result[k]=v as number|null;
  }
  if(METRICS.every(k=>result[k]===null))throw new Error("Enter at least one observed metric");
  return result;
}
const validIso=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function createSnapshot(input:unknown,allowed:Channel[],approvalRevision:number,completedAt:string,now:number):Snapshot{
  const o=obj(input),channel=o.channel as Channel;
  if(o.attested!==true||!APPROVAL_CHANNELS.includes(channel)||!allowed.includes(channel))throw new Error("Select an approved platform and attest the published post and dashboard values");
  const observedAt=o.observedAt==null?new Date(now).toISOString():o.observedAt;
  if(!validIso(observedAt)||Date.parse(observedAt)<Date.parse(completedAt)||Date.parse(observedAt)>now)throw new Error("Observation must be after render completion and no later than now");
  const post=canonicalPost(channel,o.url);
  return {...post,channel,observedAt,recordedAt:new Date(now).toISOString(),approvalRevision,counts:parseCounts(o.counts),source:"manual"};
}
function validateSnapshot(v:unknown):Snapshot{
  const e=obj(v),channel=e.channel as Channel;
  if(!APPROVAL_CHANNELS.includes(channel)||e.source!=="manual"||!validIso(e.observedAt)||!validIso(e.recordedAt)||
     Date.parse(e.observedAt)>Date.parse(e.recordedAt)||!Number.isSafeInteger(e.approvalRevision)||Number(e.approvalRevision)<1)throw new Error("Invalid recorded metrics");
  const post=canonicalPost(channel,e.url);
  if(e.postKey!==post.postKey||e.url!==post.url)throw new Error("Invalid recorded post");
  parseCounts(e.counts);
  return e as Snapshot;
}
export function readPerformance(value:unknown):PerformanceRecord|null{
  if(value===undefined||value===null)return null;
  const r=obj(value);
  if(r.schema!==1||!Number.isSafeInteger(r.revision)||Number(r.revision)<1||!Array.isArray(r.entries)||r.entries.length>3||
    !Array.isArray(r.history)||r.history.length!==r.revision||r.history.length>50)throw new Error("Invalid performance record");
  const entries=r.entries.map(validateSnapshot);
  if(new Set(entries.map(e=>e.channel)).size!==entries.length)throw new Error("Duplicate stored platform");
  for(const [i,h] of r.history.entries()){
    const row=obj(h);
    if(row.revision!==i+1||!validIso(row.at)||!["record","remove"].includes(String(row.action))||validateSnapshot(row.snapshot).channel!==row.channel)throw new Error("Invalid performance history");
  }
  return r as PerformanceRecord;
}
export function applyPerformance(current:PerformanceRecord|null,action:"record"|"remove",channel:Channel,snapshot:Snapshot|null,now:number):PerformanceRecord{
  if(!APPROVAL_CHANNELS.includes(channel))throw new Error("Invalid platform");
  const previous=current?.entries.find(e=>e.channel===channel);
  if((current?.history.length??0)>=50)throw new Error("Performance history limit reached");
  if(action==="record"){
    if(!snapshot||snapshot.channel!==channel)throw new Error("Invalid snapshot");
    if(previous&&(previous.postKey!==snapshot.postKey||Date.parse(snapshot.observedAt)<Date.parse(previous.observedAt)))throw new Error("Remove an incorrect post first, or use a newer observation");
  }else if(!previous)throw new Error("No reported post to remove");
  const revision=(current?.revision??0)+1;
  const entries=(current?.entries??[]).filter(e=>e.channel!==channel);
  if(action==="record")entries.push(snapshot!);
  return {schema:1,revision,entries,history:[...(current?.history??[]),{revision,at:new Date(now).toISOString(),action,channel,snapshot:action==="record"?snapshot!:previous!}]};
}
export function summarizeAnalytics(rows:AnalyticsRow[],cohort:AnalyticsRow[]=rows){
  const operational={completed:rows.length,approved:0,queued:0,simulated:0,blocked:0,automatic:0,stale:0,invalid:0,attempts:0};
  const seen=new Map<string,number>();
  for(const r of rows){
    if(r.invalid)operational.invalid++;
    if(r.approvalStatus==="approved")operational.approved++;
    if(r.dryRunStatus==="queued")operational.queued++;
    if(r.dryRunStatus==="simulated")operational.simulated++;
    if(r.dryRunStatus==="blocked")operational.blocked++;
    if(r.dryRunStatus==="stale")operational.stale++;
    if(r.automatic)operational.automatic++;
    operational.attempts+=r.attempts;
  }
  for(const r of cohort)for(const e of r.performance?.entries??[])seen.set(e.postKey,(seen.get(e.postKey)??0)+1);
  const platform=APPROVAL_CHANNELS.map(channel=>{
    const entries=rows.flatMap(r=>r.performance?.entries.filter(e=>e.channel===channel)??[]).filter(e=>seen.get(e.postKey)===1);
    const counts=Object.fromEntries(METRICS.map(k=>{const known=entries.filter(e=>e.counts[k]!==null);return [k,{value:known.length?known.reduce((s,e)=>s+e.counts[k]!,0):null,coverage:known.length}];})) as Record<Metric,{value:number|null;coverage:number}>;
    const matched=entries.filter(e=>e.counts.views!==null&&e.counts.views>0&&e.counts.likes!==null&&e.counts.comments!==null&&e.counts.shares!==null);
    const views=matched.reduce((s,e)=>s+e.counts.views!,0);
    const interactions=matched.reduce((s,e)=>s+e.counts.likes!+e.counts.comments!+e.counts.shares!,0);
    return {channel,posts:entries.length,counts,interactionsPerView:views?interactions/views*100:null,rateCoverage:matched.length};
  });
  return {operational,platform,duplicatePostKeys:[...seen.values()].filter(n=>n>1).length};
}
