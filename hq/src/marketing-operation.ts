import { validDate, istDate, type Channel } from "./campaign-intelligence.ts";
import { PRODUCTS, GOALS, reviewIssues, type Catalog, type ProductKey, type Profile } from "./marketing-profile.ts";
import { PILOT_PRIORITY } from "./marketing-pilot.ts";
import type { AnalyticsRow } from "./marketing-performance.ts";
import type { PublishEntry } from "./marketing-publish.ts";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const dayPlus=(day:string,n:number)=>new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
const goalLabel:Record<Profile["goal"],string>={awareness:"Awareness (sessions only)",early_access:"Early access signup",beta_recruitment:"Beta tester signup",signup:"Signup",purchase:"Purchase"};
export {goalLabel};
export type Tracking={campaign:string;start:string;end:string;productKey:ProductKey;kitId:string;destination:string};
function safeUrl(value:string){const u=new URL(value);if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)throw new Error("Use an HTTPS destination without credentials, port or fragment");for(const k of u.searchParams.keys())if(/token|signature|secret|password|session|auth|credential|api[-_]?key/i.test(k))throw new Error("Do not tag a signed or credential-bearing URL");return u;}
function campaignId(product:ProductKey,kitId:string,start:string){if(!Object.hasOwn(PRODUCTS,product)||!uuid.test(kitId)||!validDate(start))throw new Error("Invalid campaign identity");return "cf-"+product+"-"+start+"-"+kitId.toLowerCase();}
export function buildTrackingLink(destination:string,product:ProductKey,kitId:string,start:string):Tracking{
 const u=safeUrl(destination),campaign=campaignId(product,kitId,start);
 const expected:Record<string,string>={utm_source:"creatorflow",utm_medium:"organic_social",utm_campaign:campaign};
 for(const k of u.searchParams.keys())if(/^utm_/i.test(k)&&(!Object.hasOwn(expected,k)||u.searchParams.getAll(k).length!==1||u.searchParams.get(k)!==expected[k]))throw new Error("Existing campaign tags differ; use the verified untagged destination");
 for(const [k,v] of Object.entries(expected))u.searchParams.set(k,v);
 if(u.href.length>1000)throw new Error("Tagged destination exceeds brief link limit");
 return {campaign,start,end:dayPlus(start,29),productKey:product,kitId:kitId.toLowerCase(),destination:u.href};
}
export function trackingFromDestination(destination:string,product:ProductKey,kitId:string):Tracking|null{
 try{const u=safeUrl(destination),tag=u.searchParams.get("utm_campaign")??"",prefix="cf-"+product+"-",start=tag.slice(prefix.length,prefix.length+10);
 const result=buildTrackingLink(destination,product,kitId,start);
 return u.searchParams.get("utm_source")==="creatorflow"&&u.searchParams.get("utm_medium")==="organic_social"&&tag===result.campaign?result:null;}catch{return null;}
}
export type CampaignMeasurement={version:1;revision:number;campaign:string;destination:string;goal:Profile["goal"];approvalRevision:number;postKey:string;from:string;to:string;sessions:number;convertedSessions:number|null;source:"manual_destination_dashboard";recordedAt:string;removed:boolean};
const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=1_000_000_000;
export function readMeasurement(value:unknown):CampaignMeasurement|null{
 if(value==null)return null;
 const r=object(value);
 if(r.version!==1||!Number.isSafeInteger(r.revision)||Number(r.revision)<1||typeof r.campaign!=="string"||typeof r.destination!=="string"||!GOALS.includes(r.goal as Profile["goal"])||!Number.isSafeInteger(r.approvalRevision)||Number(r.approvalRevision)<1||typeof r.postKey!=="string"||!r.postKey||typeof r.from!=="string"||!validDate(r.from)||typeof r.to!=="string"||!validDate(r.to)||r.from>r.to||!count(r.sessions)||(r.goal==="awareness"?r.convertedSessions!==null:(!count(r.convertedSessions)||Number(r.convertedSessions)>Number(r.sessions)))||r.source!=="manual_destination_dashboard"||typeof r.recordedAt!=="string"||!Number.isFinite(Date.parse(r.recordedAt))||typeof r.removed!=="boolean")throw new Error("Invalid protected campaign measurement");
 return r as CampaignMeasurement;
}
export function makeMeasurement(input:unknown,tracking:Tracking,goal:Profile["goal"],approvalRevision:number,postKey:string,previous:CampaignMeasurement|null,now:Date):CampaignMeasurement{
 const o=object(input),today=istDate(now);
 if(o.attested!==true||o.campaign!==tracking.campaign||typeof o.from!=="string"||typeof o.to!=="string"||!validDate(o.from)||!validDate(o.to)||o.from<tracking.start||o.to>tracking.end||o.from>o.to||o.to>today||!count(o.sessions)||(goal==="awareness"?o.convertedSessions!==null:(!count(o.convertedSessions)||Number(o.convertedSessions)>Number(o.sessions))))throw new Error("Enter observed campaign sessions and converted sessions for the same valid pilot date range");
 if(previous&&!previous.removed&&(previous.campaign!==tracking.campaign||previous.goal!==goal||previous.destination!==tracking.destination))throw new Error("Remove the previous measurement before changing campaign identity");
 return {version:1,revision:(previous?.revision??0)+1,campaign:tracking.campaign,destination:tracking.destination,goal,approvalRevision,postKey,from:o.from,to:o.to,sessions:o.sessions as number,convertedSessions:o.convertedSessions as number|null,source:"manual_destination_dashboard",recordedAt:now.toISOString(),removed:false};
}
export type PilotRow=AnalyticsRow&{tracking:Tracking|null;publication:Pick<PublishEntry,"channel"|"state"|"updatedAt"|"approvalRevision"|"options">[];measurement:CampaignMeasurement|null;measurementCurrent:boolean};
export function productPilotReadiness(catalog:Catalog){
 return PILOT_PRIORITY.map(p=>{const kits=catalog.kits.filter(k=>k.profile?.productKey===p.product);return {...p,kits:kits.map(k=>({id:k.id,name:k.name,issues:reviewIssues(k.profile!,catalog),release:k.profile!.release,goal:k.profile!.goal})),ready:kits.some(k=>!reviewIssues(k.profile!,catalog).length)};});
}
export function summarizePilot(rows:PilotRow[],day:string){
 if(!validDate(day))throw new Error("Invalid review date");
 const products=PILOT_PRIORITY.map(p=>{const own=rows.filter(r=>r.productKey===p.product),valid=own.filter(r=>!r.invalid);
 return {product:p.product,completedToday:valid.filter(r=>istDate(new Date(r.completedAt))===day).length,approved:valid.filter(r=>r.approvalStatus==="approved").length,simulated:valid.filter(r=>r.dryRunStatus==="simulated").length,
 submittedToday:valid.flatMap(r=>r.publication).filter(e=>e.state==="submitted"&&istDate(new Date(e.updatedAt))===day).length,
 reconciliation:valid.flatMap(r=>r.publication).filter(e=>e.state==="in_flight"||e.state==="uncertain").length,processing:valid.flatMap(r=>r.publication).filter(e=>e.state==="processing").length,invalid:own.length-valid.length};});
 const groups=new Map<string,PilotRow[]>();
 for(const row of rows)if(row.tracking||row.measurement&&!row.measurement.removed){const id=row.tracking?.campaign??row.measurement!.campaign;groups.set(id,[...(groups.get(id)??[]),row]);}
 const campaigns=[...groups].map(([id,all])=>{const reported=all.filter(r=>r.measurement&&!r.measurement.removed),current=reported.filter(r=>r.measurementCurrent&&!r.invalid),destinations=new Set(all.map(r=>r.tracking?.destination??r.measurement?.destination));
 const ambiguous=reported.length>1||destinations.size>1;
 const measurement=!ambiguous&&current.length===1?current[0].measurement:null;
 return {id,productKey:all[0].tracking?.productKey??all[0].productKey,anchorJobs:all.length,reported:reported.length,ambiguous,measurement,rate:measurement&&measurement.sessions>0&&measurement.convertedSessions!==null?measurement.convertedSessions/measurement.sessions*100:null};});
 return {products,campaigns,unassigned:rows.filter(r=>!r.productKey).length};
}
export const channelLabels:Record<Channel,string>={youtube_shorts:"YouTube",instagram_reels:"Instagram",facebook_reels:"Facebook"};
