import type { Channel } from "./campaign-intelligence";
import type { ProductKey } from "./marketing-profile";

export const APPROVAL_CHANNELS=["youtube_shorts","instagram_reels","facebook_reels"] as const;
export const REVIEW_CHECKS={
  playback:"Watched the exact rendered MP4 from beginning to end",
  accuracy:"Verified product claims, current release status and destination",
  mediaRights:"Confirmed rights to visuals, voiceover and music",
  captions:"Checked readability, language and audio/subtitle timing",
  platform:"Reviewed title, caption, hashtags and suitability for selected platforms",
} as const;
export type Checks=Record<keyof typeof REVIEW_CHECKS,boolean>;
export const EMPTY_CHECKS:Checks={playback:false,accuracy:false,mediaRights:false,captions:false,platform:false};
export type PlatformCopy={channel:Channel;title:string;caption:string;hashtags:string[]};
export type Packet={platforms:PlatformCopy[];scheduledAt:string|null};
export type Binding={jobId:string;projectId:string;outputPath:string;leaseId:string;completedAt:string;kitId:string;briefRevision:string;briefDigest:string;productKey:ProductKey;destination:string;allowedChannels:Channel[]};
export type ReviewStatus="pending_review"|"approved"|"changes_requested"|"rejected"|"revoked";
export type Decision="submit"|"approve"|"request_changes"|"reject"|"revoke";
export type Event={revision:number;action:Decision;actor:string;at:string;note:string;packet?:Packet;checks?:Checks};
export type Review={schema:1;revision:number;status:ReviewStatus;binding:Binding;packet:Packet;checks:Checks;history:Event[]};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown,max:number,min=1)=>{if(typeof v!=="string"||v.trim().length<min||v.length>max||/[\u0000-\u0008\u000B-\u001F\u007F]/u.test(v))throw new Error("Invalid text field");return v.trim();};
export function sameBinding(a:Binding,b:Binding):boolean{
  return a.jobId===b.jobId&&a.projectId===b.projectId&&a.outputPath===b.outputPath&&a.leaseId===b.leaseId&&a.completedAt===b.completedAt&&a.kitId===b.kitId&&a.briefRevision===b.briefRevision&&a.briefDigest===b.briefDigest&&a.productKey===b.productKey&&a.destination===b.destination&&a.allowedChannels.join(",")===b.allowedChannels.join(",");
}
export function parsePacket(input:unknown,allowed:Channel[],now:number):Packet{
  const p=object(input);
  if(Object.keys(p).length!==2||!Array.isArray(p.platforms)||p.platforms.length<1||p.platforms.length>3)throw new Error("Select one or more allowed platforms");
  const platforms=p.platforms.map(value=>{
    const row=object(value);
    const channel=row.channel as Channel;
    if(Object.keys(row).length!==4||!APPROVAL_CHANNELS.includes(channel)||!allowed.includes(channel))throw new Error("Invalid platform selection");
    if(!Array.isArray(row.hashtags)||row.hashtags.length>12)throw new Error("Use at most 12 hashtags per platform");
    const hashtags=row.hashtags.map(h=>{
      if(typeof h!=="string"||h.length>50||!/^#[\p{L}\p{M}\p{N}_]+$/u.test(h))throw new Error("Invalid hashtag");return h;
    });
    if(new Set(hashtags.map(h=>h.toLowerCase())).size!==hashtags.length)throw new Error("Remove duplicate hashtags");
    return {channel,title:text(row.title,100),caption:text(row.caption,1800),hashtags};
  });
  if(new Set(platforms.map(p=>p.channel)).size!==platforms.length)throw new Error("Duplicate platform");
  let scheduledAt:string|null=null;
  if(p.scheduledAt!==null){
    if(typeof p.scheduledAt!=="string")throw new Error("Invalid schedule");
    const when=Date.parse(p.scheduledAt);
    if(!Number.isFinite(when)||new Date(when).toISOString()!==p.scheduledAt||when<=now||when>now+180*86400000)throw new Error("Choose a future date within 180 days");
    scheduledAt=p.scheduledAt;
  }
  return {platforms,scheduledAt};
}
export function checksComplete(input:unknown):input is Checks{
  const c=object(input);
  return Object.keys(c).length===Object.keys(REVIEW_CHECKS).length&&Object.keys(REVIEW_CHECKS).every(k=>c[k]===true);
}
export function reviewState(input:unknown):Review|null{
  if(input===undefined||input===null)return null;
  const r=object(input);
  if(r.schema!==1||!Number.isInteger(r.revision)||(r.revision as number)<1||!["pending_review","approved","changes_requested","rejected","revoked"].includes(String(r.status))||!r.binding||!r.packet||!r.checks||!Array.isArray(r.history)||r.history.length!==r.revision||r.history.length>30)throw new Error("Invalid protected review record");
  return r as Review;
}
export function applyReview(current:Review|null,binding:Binding,action:Decision,expectedRevision:number,input:{packet?:unknown;checks?:unknown;note?:unknown},actor:string,now:number):Review{
  if(expectedRevision!==(current?.revision??0))throw new Error("Review changed; reload before deciding");
  if(current&&!sameBinding(current.binding,binding))throw new Error("Rendered output or brief changed; review another render");
  if(current&&current.history.length>=30)throw new Error("Review history limit reached; create a new render");
  const revision=expectedRevision+1;
  const event:Event={revision,action,actor,at:new Date(now).toISOString(),note:""};
  let packet:Packet,checks= {...EMPTY_CHECKS},status:ReviewStatus;
  if(action==="submit"){
    if(current?.status==="approved")throw new Error("Revoke approval before changing the publishing packet");
    if(revision>28)throw new Error("Review history limit reached; create a new render");
    packet=parsePacket(input.packet,binding.allowedChannels,now);status="pending_review";event.packet=packet;
  }else{
    if(!current)throw new Error("Submit the publishing packet for review first");
    packet=current.packet;
    if(action==="approve"){
      if(current.status!=="pending_review"||!checksComplete(input.checks))throw new Error("Review must be pending and every checklist item confirmed");
      parsePacket(packet,binding.allowedChannels,now);checks={...input.checks};status="approved";event.checks=checks;event.packet=packet;
    }else if(action==="request_changes"||action==="reject"){
      if(current.status!=="pending_review")throw new Error("Only pending reviews can be rejected or sent for changes");
      event.note=text(input.note,500);status=action==="reject"?"rejected":"changes_requested";
    }else if(action==="revoke"){
      if(current.status!=="approved")throw new Error("Only approved reviews can be revoked");
      event.note=text(input.note,500);status="revoked";
    }else throw new Error("Unknown review action");
  }
  return {schema:1,revision,status,binding,packet,checks,history:[...(current?.history??[]),event]};
}
