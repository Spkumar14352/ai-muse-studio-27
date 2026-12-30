import { APPROVAL_CHANNELS, checksComplete, parsePacket, type Binding, type Review } from "./marketing-approval.ts";
import type { Channel } from "./campaign-intelligence";

export const PLATFORM: Record<Channel, "youtube"|"instagram"|"facebook"> = {
  youtube_shorts:"youtube", instagram_reels:"instagram", facebook_reels:"facebook",
};
export type Destination = { channel:Channel; connectionId:string; accountId:string; label:string };
export type DryRunStatus = "queued"|"blocked"|"simulated"|"cancelled";
export type DryRun = {
  schema:1; mode:"dry-run"; revision:number; approvalRevision:number; approvalDigest:string;
  dueAt:string; automatic?:boolean; nextAttemptAt?:string|null; destinations:Destination[]; status:DryRunStatus; attempts:number;
  history:{revision:number;approvalRevision:number;action:"queue"|"simulate"|"block"|"cancel"|"auto_enable"|"auto_disable";at:string;actor:string;message:string}[];
};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readDryRun(input:unknown):DryRun|null{
  if(input===null||input===undefined)return null;
  const r=obj(input);
  if(r.schema!==1||r.mode!=="dry-run"||!Number.isSafeInteger(r.revision)||Number(r.revision)<1||
    !Number.isSafeInteger(r.approvalRevision)||Number(r.approvalRevision)<1||
    typeof r.approvalDigest!=="string"||!(/^[0-9a-f]{64}$/.test(r.approvalDigest))||
    typeof r.dueAt!=="string"||!Number.isFinite(Date.parse(r.dueAt))||
    !["queued","blocked","simulated","cancelled"].includes(String(r.status))||
    !Number.isSafeInteger(r.attempts)||Number(r.attempts)<0||Number(r.attempts)>5||
    !Array.isArray(r.destinations)||!r.destinations.length||r.destinations.length>3||
    !Array.isArray(r.history)||r.history.length!==r.revision||r.history.length>50)throw new Error("Invalid protected dry-run record");
  if(r.automatic!==undefined&&typeof r.automatic!=="boolean")throw new Error("Invalid automation state");
  if(r.nextAttemptAt!==undefined&&r.nextAttemptAt!==null&&(typeof r.nextAttemptAt!=="string"||!Number.isFinite(Date.parse(r.nextAttemptAt))))throw new Error("Invalid retry time");
  if(r.automatic===true&&(typeof r.nextAttemptAt!=="string"||!["queued","blocked"].includes(String(r.status))||Number(r.attempts)>=5))throw new Error("Invalid automatic dry-run state");
  const d=r.destinations.map(obj);
  if(d.some(x=>!APPROVAL_CHANNELS.includes(x.channel as Channel)||typeof x.connectionId!=="string"||!UUID.test(x.connectionId)||typeof x.accountId!=="string"||!x.accountId||typeof x.label!=="string")||
    new Set(d.map(x=>x.channel)).size!==d.length)throw new Error("Invalid stored destinations");
  return r as DryRun;
}
export function isCurrent(record:DryRun,review:Review|null,digest:string):boolean {
  return review?.status==="approved"&&checksComplete(review.checks)&&review.revision===record.approvalRevision&&digest===record.approvalDigest;
}
export function requestedDestinations(value:unknown,review:Review):{channel:Channel;connectionId:string}[]{
  const requested=obj(value);
  const channels=review.packet.platforms.map(p=>p.channel);
  if(Object.keys(requested).length!==channels.length||channels.some(c=>typeof requested[c]!=="string"||!UUID.test(String(requested[c]))))throw new Error("Select one owned account for every approved platform");
  const ids=channels.map(c=>String(requested[c]));
  if(new Set(ids).size!==ids.length)throw new Error("Each platform requires its own account");
  return channels.map(channel=>({channel,connectionId:String(requested[channel])}));
}
export function createDryRun(previous:DryRun|null,review:Review,binding:Binding,digest:string,destinations:Destination[],actor:string,now:number):DryRun{
  if(review.status!=="approved"||!checksComplete(review.checks))throw new Error("Current approval is required");
  // Validate exact saved copy without treating an already-due approved timestamp as invalid.
  parsePacket({...review.packet,scheduledAt:null},binding.allowedChannels,now);
  const dueAt=review.packet.scheduledAt??new Date(now).toISOString();
  const due=Date.parse(dueAt);
  if(!Number.isFinite(due)||new Date(due).toISOString()!==dueAt||due>now+180*86400000)throw new Error("Invalid approved schedule");
  if(previous&&previous.approvalRevision>=review.revision)throw new Error("This approval already has a dry-run record; cancel or retry it instead");
  if(previous&&previous.history.length>=48)throw new Error("Dry-run history limit reached; create a new render");
  if(destinations.length!==review.packet.platforms.length||new Set(destinations.map(d=>d.channel)).size!==destinations.length||
     review.packet.platforms.some(p=>!destinations.some(d=>d.channel===p.channel)))throw new Error("Destinations do not match approved channels");
  const revision=(previous?.revision??0)+1;
  return {schema:1,mode:"dry-run",revision,approvalRevision:review.revision,approvalDigest:digest,dueAt,automatic:false,nextAttemptAt:null,destinations,status:"queued",attempts:0,
    history:[...(previous?.history??[]),{revision,approvalRevision:review.revision,action:"queue",at:new Date(now).toISOString(),actor,message:"Dry-run queued; no social post created"}]};
}
export function advanceDryRun(record:DryRun,action:"simulate"|"block"|"cancel",actor:string,now:number,message:string):DryRun{
  if(record.status!=="queued"&&record.status!=="blocked")throw new Error("Dry-run record is already final");
  if(record.history.length>=50)throw new Error("Dry-run history limit reached");
  if(action!=="cancel"){
    if(now<Date.parse(record.dueAt))throw new Error("Approved publishing time has not arrived");
    if(record.attempts>=5)throw new Error("Dry-run attempt limit reached");
  }
  const revision=record.revision+1;
  const attempts=record.attempts+(action==="cancel"?0:1);
  const automatic=action==="block"&&record.automatic===true&&attempts<5&&revision<49;
  return {...record,revision,automatic,nextAttemptAt:automatic?new Date(now+retryDelayMs(attempts)).toISOString():null,status:action==="simulate"?"simulated":action==="block"?"blocked":"cancelled",attempts,
    history:[...record.history,{revision,approvalRevision:record.approvalRevision,action,actor,at:new Date(now).toISOString(),message}]};
}


export function retryDelayMs(attempt:number):number {
  return Math.min(60,2**Math.max(0,Math.min(10,attempt-1)))*60_000;
}
export function canAutoRun(record:DryRun,now:number):boolean {
  return record.automatic===true&&["queued","blocked"].includes(record.status)&&record.attempts<5&&record.history.length<49&&
    typeof record.nextAttemptAt==="string"&&Date.parse(record.nextAttemptAt)<=now&&Date.parse(record.dueAt)<=now;
}
export function toggleAutomation(record:DryRun,enabled:boolean,actor:string,now:number):DryRun {
  if(record.status!=="queued"&&record.status!=="blocked")throw new Error("Dry-run record already final");
  if(Boolean(record.automatic)===enabled)throw new Error("Automation state unchanged");
  if(record.history.length>=50||(enabled&&(record.attempts>=5||record.history.length>=48)))throw new Error("Automation limit reached");
  const revision=record.revision+1;
  const lastBlock=Date.parse(record.history.at(-1)?.at??record.dueAt);
  const nextAttemptAt=enabled?new Date(Math.max(now,Date.parse(record.dueAt),record.status==="blocked"?(Number.isFinite(lastBlock)?lastBlock:now)+retryDelayMs(record.attempts):0)).toISOString():null;
  return {...record,revision,automatic:enabled,nextAttemptAt,history:[...record.history,{revision,approvalRevision:record.approvalRevision,action:enabled?"auto_enable":"auto_disable",at:new Date(now).toISOString(),actor,message:enabled?"Automatic dry-run enabled; no social post will be made":"Automatic dry-run paused"}]};
}
