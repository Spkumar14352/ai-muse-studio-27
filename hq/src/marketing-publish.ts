import { APPROVAL_CHANNELS } from "./marketing-approval.ts";
import type { Channel } from "./campaign-intelligence";
export type Visibility="private"|"unlisted"|"public";
export type PublishOptions={visibility:Visibility;madeForKids:boolean;synthetic:boolean;shareToFeed:boolean};
export type PublishEntry={channel:Channel;connectionId:string;accountId:string;approvalRevision:number;scheduleRevision:number;options:PublishOptions;state:"in_flight"|"processing"|"submitted"|"uncertain";providerId?:string;startedAt:string;updatedAt:string};
export type Publication={version:1;revision:number;entries:PublishEntry[]};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
export const validProviderId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function publishOptions(value:unknown,channel:Channel):PublishOptions{
 const o=obj(value);
 if(!["private","unlisted","public"].includes(String(o.visibility))||typeof o.madeForKids!=="boolean"||typeof o.synthetic!=="boolean"||typeof o.shareToFeed!=="boolean"||(channel!=="youtube_shorts"&&(o.visibility!=="public"||o.synthetic||o.madeForKids))||(channel!=="instagram_reels"&&o.shareToFeed))throw new Error("Invalid publishing options; Meta synthetic/child-directed content requires separate platform review");
 return {visibility:o.visibility as Visibility,madeForKids:o.madeForKids,synthetic:o.synthetic,shareToFeed:o.shareToFeed};
}
export function readPublication(value:unknown):Publication|null{
 if(value==null)return null;
 const p=obj(value);
 if(p.version!==1||!Number.isSafeInteger(p.revision)||Number(p.revision)<1||!Array.isArray(p.entries)||p.entries.length<1||p.entries.length>3)throw new Error("Invalid publication record");
 const entries=p.entries.map(obj);
 if(new Set(entries.map(e=>e.channel)).size!==entries.length||entries.some(e=>!APPROVAL_CHANNELS.includes(e.channel as Channel)||!validProviderId(e.connectionId)||!validProviderId(e.accountId)||!Number.isSafeInteger(e.approvalRevision)||Number(e.approvalRevision)<1||!Number.isSafeInteger(e.scheduleRevision)||Number(e.scheduleRevision)<1||!["in_flight","processing","submitted","uncertain"].includes(String(e.state))||typeof e.startedAt!=="string"||!Number.isFinite(Date.parse(e.startedAt))||typeof e.updatedAt!=="string"||!Number.isFinite(Date.parse(e.updatedAt))||(e.providerId!==undefined&&!validProviderId(e.providerId))||(["submitted","processing"].includes(String(e.state))&&!validProviderId(e.providerId))||(e.state==="processing"&&e.channel!=="instagram_reels")))throw new Error("Invalid publication entry");
 for(const e of entries)publishOptions(e.options,e.channel as Channel);
 return p as Publication;
}
export function replaceEntry(previous:Publication|null,entry:PublishEntry):Publication{
 return {version:1,revision:(previous?.revision??0)+1,entries:[...(previous?.entries??[]).filter(e=>e.channel!==entry.channel),entry]};
}
export function enabledChannels(env:Record<string,string|undefined>):Channel[]{
 if(env.VERCEL_ENV!=="production"||env.HQ_MARKETING_LIVE_PUBLISH_ENABLED!=="true")return [];
 return APPROVAL_CHANNELS.filter(c=>env["HQ_MARKETING_LIVE_"+({youtube_shorts:"YOUTUBE",instagram_reels:"INSTAGRAM",facebook_reels:"FACEBOOK"}[c])+"_ENABLED"]==="true");
}
