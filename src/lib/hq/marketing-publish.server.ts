import { enabledChannels, publishOptions, readPublication, replaceEntry, type PublishEntry, type Publication } from "../../../hq/src/marketing-publish.ts";
import { PLATFORM, readDryRun } from "../../../hq/src/marketing-schedule.ts";
import type { Review } from "../../../hq/src/marketing-approval.ts";
import type { Channel } from "../../../hq/src/campaign-intelligence";
import { inspectAcceptance } from "./marketing-acceptance.server.ts";
import { scheduleRevisionGuard, storedDestinationsCurrent } from "./marketing-schedule.server.ts";
import { performanceRevisionGuard } from "./performance-guard.server.ts";
import { probeAccount, storedStatus, missingScopes } from "./social-account-probe.server.ts";
import { publishProvider } from "./publish-provider.server.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const ok=(body:Record<string,unknown>)=>({status:200,body:{ok:true,...body}});
const fail=(error:string,status=409)=>({status,body:{ok:false,error}});
type Job={id:string;output_path:string|null;lease_id:string|null;completed_at:string|null;output_metadata:unknown};
// Manual HQ only. No scheduler, no automatic retry, no legacy scheduled_posts writes.
export async function marketingPublish(db:any,owner:string,body:Record<string,unknown>,job:Job,review:Review|null,context:()=>Promise<unknown>,objectExists:()=>Promise<boolean>,execution:"manual"|"worker"){
 const enabled=enabledChannels(process.env);
 const meta=obj(job.output_metadata);
 let previous:Publication|null;
 try{previous=readPublication(meta.hq_publication);}catch{return fail("Invalid protected publication record");}
 if(execution!=="manual")return fail("Worker cannot publish",403);
 if(body.action==="approval-publish-status")return ok({publication:previous,enabled});
 const channel=body.channel as Channel;
 if(!enabled.includes(channel))return fail("Live publishing disabled for this platform",503);
 if(body.action!=="approval-publish-start"&&body.action!=="approval-publish-continue")return fail("Unknown publish action",400);
 if(body.confirm!==true||body.expectedPublicationRevision!==(previous?.revision??0)||!review||body.expectedReviewRevision!==review.revision)return fail("Explicit confirmation and current revisions required");
 if(previous?.entries.some(e=>e.state==="in_flight"))return fail("An attempt is in flight or requires manual reconciliation; do not retry");
 const existing=previous?.entries.find(e=>e.channel===channel);
 const continuing=body.action==="approval-publish-continue";
 if(continuing?(!existing||existing.state!=="processing"||channel!=="instagram_reels"):!!existing)return fail("This render already has an attempt, or no pending Instagram container exists");
 let options;
 try{options=publishOptions(body.options,channel);}catch{return fail("Invalid audience or disclosure choices");}
 let dry;
 try{dry=readDryRun(meta.hq_dry_run);}catch{return fail("Invalid simulation");}
 if(!dry||body.expectedScheduleRevision!==dry.revision||Date.parse(dry.dueAt)>Date.now())return fail("Current due simulation required");
 const destination=dry.destinations.find(d=>d.channel===channel);
 const copy=review.packet.platforms.find(p=>p.channel===channel);
 if(!destination||!copy||body.connectionId!==destination.connectionId||body.accountId!==destination.accountId)return fail("Selected destination changed");
 const caption=[copy.caption,copy.hashtags.join(" ")].filter(Boolean).join("\n\n");
 if(channel==="instagram_reels"&&[copy.title,caption].join("\n\n").length>2200)return fail("Approved Instagram caption exceeds 2200 characters; revise approval");
 if(existing&&(existing.approvalRevision!==review.revision||existing.scheduleRevision!==dry.revision||existing.connectionId!==destination.connectionId||existing.accountId!==destination.accountId||JSON.stringify(existing.options)!==JSON.stringify(options)))return fail("Pending container binding changed; reconcile manually");
 const validate=()=>inspectAcceptance({jobId:job.id,review,dryRun:meta.hq_dry_run,validateSource:context,objectExists,destinationsCurrent:r=>storedDestinationsCurrent(db,owner,r,review)});
 if((await validate()).outcome!=="simulation-verified")return fail("M9 acceptance checks must pass");
 const timestamp=new Date().toISOString();
 const entry:PublishEntry={channel,connectionId:destination.connectionId,accountId:destination.accountId,approvalRevision:review.revision,scheduleRevision:dry.revision,options,state:"in_flight",startedAt:existing?.startedAt??timestamp,updatedAt:timestamp,...(existing?.providerId?{providerId:existing.providerId}:{})};
 const claimed=replaceEntry(previous,entry);
 async function save(base:Record<string,unknown>,next:Publication,allowInFlight=false){
  let q=db.from("professional_render_jobs").update({output_metadata:{...base,hq_publication:next}}).eq("id",job.id).eq("user_id",owner).eq("status","completed").eq("output_path",job.output_path).eq("lease_id",job.lease_id).eq("completed_at",job.completed_at).eq("output_metadata->hq_approval->>revision",String(review!.revision));
  q=performanceRevisionGuard(scheduleRevisionGuard(q,base),base,allowInFlight);
  const {data,error}=await q.select("id").maybeSingle();return !error&&!!data;
 }
 // Read-only preflight before durable claim, so invalid credentials do not consume an attempt.
 let token:string,graph:string,video:Blob|undefined,url:string|undefined;
 try{
  const {data:a,error}=await db.from("platform_connections").select("id,platform,account_id,status,expires_at,scopes,metadata,access_token_encrypted,token_iv").eq("user_id",owner).eq("id",destination.connectionId).eq("platform",PLATFORM[channel]).maybeSingle();
  if(error||!a||a.account_id!==destination.accountId||storedStatus(a)!=="unverified"||obj(a.metadata).scope_source!=="provider-response"||missingScopes(PLATFORM[channel],a.scopes??[]).length||!a.access_token_encrypted||!a.token_iv)return fail("Reconnect exact account");
  const {decryptSecret}=await import("@/lib/oauth-crypto.server");
  const providers=await import("@/lib/oauth-providers.server");
  graph=providers.GRAPH;token=await decryptSecret(a.access_token_encrypted,a.token_iv);
  const identity=await probeAccount(PLATFORM[channel],destination.accountId,token,a.scopes??[],obj(a.metadata).scope_source,graph);
  if(identity.status!==(channel==="youtube_shorts"?"identity-verified":"verified")||identity.missing.length)return fail("Live destination verification failed");
  if(channel==="youtube_shorts"){
   const r=await fetch("https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&maxResults=50",{headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   if(!r.ok)return fail("YouTube channel identity unavailable");
   const result=obj(await r.json());if(result.nextPageToken||!Array.isArray(result.items)||result.items.length!==1||obj(result.items[0]).id!==destination.accountId)return fail("YouTube token must identify exactly one selected channel");
  }else{
   const r=await fetch(graph+"/me/accounts?"+new URLSearchParams({fields:"id,tasks,access_token,instagram_business_account{id}",limit:"100"}),{headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   if(!r.ok)return fail("Page token unavailable");
   const payload=obj(await r.json());const pages=Array.isArray(payload.data)?payload.data.map(obj):[];const page=pages.find(p=>(channel==="facebook_reels"?p.id:obj(p.instagram_business_account).id)===destination.accountId&&Array.isArray(p.tasks)&&p.tasks.some(t=>t==="CREATE_CONTENT"||t==="MANAGE"));if(!page||typeof page.access_token!=="string")return fail("Page token identity mismatch");token=page.access_token;
  }
  if(channel==="youtube_shorts"){
   if(typeof meta.bytes!=="number"||meta.bytes>32*1024*1024)return fail("Render exceeds HQ upload limit (32 MiB)");
   const {data,error}=await db.storage.from("professional-renders").download(job.output_path);if(error||!data||data.size!==meta.bytes||data.type!=="video/mp4")return fail("Verified MP4 download unavailable");video=data;
  }else if(!continuing){
   const signed=await db.storage.from("professional-renders").createSignedUrl(job.output_path,900);if(signed.error||!signed.data?.signedUrl)return fail("Render URL unavailable");url=signed.data.signedUrl;
  }
 }catch{return fail("Publishing preflight unavailable",503);}
 if(!enabledChannels(process.env).includes(channel)||(await validate()).outcome!=="simulation-verified")return fail("Publishing conditions changed; refresh");
 try{if(!await save(meta,claimed))return fail("Workflow changed concurrently; no upload attempted");}catch{return fail("Could not claim publishing attempt; refresh",503);}
 let next:PublishEntry;
 try{
  if(!enabledChannels(process.env).includes(channel))throw new Error("Publishing paused");
  const result=await publishProvider({channel,accountId:destination.accountId,token,graph,title:copy.title,caption,options,video,url,container:continuing?existing?.providerId:undefined});
  next={...entry,...result,updatedAt:new Date().toISOString()};
 }catch{next={...entry,state:"uncertain",updatedAt:new Date().toISOString()};}
 const final=replaceEntry(claimed,next);
 try{if(await save({...meta,hq_publication:claimed},final,true))return ok({publication:final,enabled});}catch{/* Never retry an ambiguous provider effect. */}
 return fail("Attempt outcome not stored; reconcile with provider before any further action",503);
}
