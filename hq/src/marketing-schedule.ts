import { APPROVAL_CHANNELS, checksComplete, parsePacket, type Binding, type Review } from "./marketing-approval.ts";
import type { Channel } from "./campaign-intelligence";

export const PLATFORM: Record<Channel, "youtube"|"instagram"|"facebook"> = {
  youtube_shorts:"youtube", instagram_reels:"instagram", facebook_reels:"facebook",
};
export type Destination = { channel:Channel; connectionId:string; accountId:string; label:string };
export type DryRunStatus = "queued"|"blocked"|"simulated"|"cancelled";
export type DryRun = {
  schema:1; mode:"dry-run"; revision:number; approvalRevision:number; approvalDigest:string;
  dueAt:string; destinations:Destination[]; status:DryRunStatus; attempts:number;
  history:{revision:number;approvalRevision:number;action:"queue"|"simulate"|"block"|"cancel";at:string;actor:string;message:string}[];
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
  return {schema:1,mode:"dry-run",revision,approvalRevision:review.revision,approvalDigest:digest,dueAt,destinations,status:"queued",attempts:0,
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
  return {...record,revision,status:action==="simulate"?"simulated":action==="block"?"blocked":"cancelled",attempts:record.attempts+(action==="cancel"?0:1),
    history:[...record.history,{revision,approvalRevision:record.approvalRevision,action,actor,at:new Date(now).toISOString(),message}]};
}
