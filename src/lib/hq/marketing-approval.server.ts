import { verifyPilotDestination } from "./live-pilot.server.ts";
import { enabledChannels } from "../../../hq/src/marketing-publish.ts";
import { trackingFromDestination } from "../../../hq/src/marketing-operation.ts";
import type { LivePilotReport } from "../../../hq/src/marketing-live-pilot.ts";
import { marketingCampaignMeasurement } from "./marketing-campaign.server.ts";
import { marketingPublish } from "./marketing-publish.server.ts";
import { createHash } from "node:crypto";
import { inspectAcceptance } from "./marketing-acceptance.server.ts";
import { performanceRevisionGuard } from "./performance-guard.server.ts";
import { approvalDigest, marketingSchedule, scheduleOptions, scheduleRevisionGuard, storedDestinationsCurrent } from "./marketing-schedule.server.ts";
import { isCurrent, readDryRun } from "../../../hq/src/marketing-schedule.ts";
import { APPROVAL_CHANNELS, applyReview, reviewState, sameBinding, type Binding, type Decision, type Packet, type Review } from "../../../hq/src/marketing-approval.ts";
import { readProfile, reviewIssues, PRODUCTS, type Catalog } from "../../../hq/src/marketing-profile.ts";
import { UUID, isMarketingManifest } from "../../../hq/src/marketing-render.ts";
import { buildCreative, type Creative } from "../../../hq/src/creative-orchestration.ts";
import { buildCalendar, validDate, type Channel } from "../../../hq/src/campaign-intelligence.ts";

type Reply={body:Record<string,unknown>;status:number};
const ok=(body:Record<string,unknown>):Reply=>({body:{ok:true,...body},status:200});
const fail=(error:string,status=400):Reply=>({body:{ok:false,error},status});
type Job={id:string;project_id:string;manifest:unknown;status:string;output_path:string|null;output_metadata:unknown;lease_id:string|null;completed_at:string|null;created_at:string};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(canonical(v))).digest("hex");
const technical=(j:Job)=>{const copy={...obj(j.output_metadata)};delete copy.hq_approval;delete copy.hq_dry_run;delete copy.hq_performance;delete copy.hq_publication;delete copy.hq_campaign_measurement;return copy;};
function outputMatches(j:Job,owner:string):boolean{
  return UUID.test(owner)&&UUID.test(j.id)&&UUID.test(j.project_id)&&typeof j.lease_id==="string"&&UUID.test(j.lease_id)&&!!j.completed_at&&j.status==="completed"&&j.output_path===owner+"/"+j.id+"/"+j.lease_id+".mp4"&&isMarketingManifest(j.manifest,owner,j.project_id);
}
function recordMatches(r:Review,j:Job):boolean{
  return r.binding.jobId===j.id&&r.binding.projectId===j.project_id&&r.binding.outputPath===j.output_path&&r.binding.leaseId===j.lease_id&&r.binding.completedAt===j.completed_at;
}

// Existing render table is service-role only; never use user-editable projects metadata as approval authority.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingApproval(db:any,owner:string,body:Record<string,unknown>,catalog:Pick<Catalog,"businesses"|"products">,execution:"manual"|"worker"="manual"):Promise<Reply>{
  const action=body.action;
  const query=()=>db.from("professional_render_jobs").select("id,project_id,manifest,status,output_path,output_metadata,lease_id,completed_at,created_at").eq("user_id",owner).eq("status","completed");
  if(action==="schedule-options")return scheduleOptions(db,owner);
  if(action==="approval-list"||action==="schedule-list"){
    const {data,error}=await query().order("completed_at",{ascending:false}).limit(50);
    if(error)return fail("Could not load review queue",503);
    const items=((data??[]) as Job[]).filter((j:Job)=>outputMatches(j,owner)).map((j:Job)=>{
      let review:Review|null=null,invalid=false;
      try{review=reviewState(obj(j.output_metadata).hq_approval);if(review&&!recordMatches(review,j))invalid=true;}catch{invalid=true;}
      if(action==="schedule-list"){
        try{
          const record=readDryRun(obj(j.output_metadata).hq_dry_run);
          if(!record&&(invalid||review?.status!=="approved"))return null;
          return {id:j.id,reviewRevision:review?.revision??0,approvalStatus:invalid?"invalid":review?.status??"unreviewed",productKey:review?.binding.productKey,
            channels:review?.packet.platforms.map(p=>p.channel)??[],packet:review?.packet??null,record,stale:!!record&&(invalid||!isCurrent(record,review,review?approvalDigest(review):""))};
        }catch{return {id:j.id,approvalStatus:"invalid",reviewRevision:review?.revision??0,channels:[],packet:null,record:null,stale:true};}
      }
      return {id:j.id,projectId:j.project_id,completedAt:j.completed_at,status:invalid?"invalid":review?.status??"unreviewed",revision:review?.revision??0,productKey:review?.binding.productKey,scheduledAt:review?.status==="approved"?review.packet.scheduledAt:null,channels:review?.packet.platforms.map(p=>p.channel)??[]};
    });
    return ok({items:items.filter(Boolean)});
  }
  if(typeof body.jobId!=="string"||!UUID.test(body.jobId))return fail("Invalid render job ID");
  const {data,error}=await query().eq("id",body.jobId).maybeSingle();
  const job=data as Job|null;
  if(error)return fail("Could not load render",503);
  if(!job||!outputMatches(job,owner))return fail("Owned completed HQ render not found",404);
  let current:Review|null;
  try{current=reviewState(obj(job.output_metadata).hq_approval);if(current&&!recordMatches(current,job))return fail("Approval record does not match the current output",409);}catch{return fail("Approval record is invalid",409);}
  const context=async()=>{
    const {data:project,error:pError}=await db.from("projects").select("metadata").eq("id",job.project_id).eq("user_id",owner).maybeSingle();
    if(pError||!project)throw new Error("Original owned render draft is unavailable");
    const saved=obj(obj(project.metadata).hqMarketingRender);
    const plan=obj(saved.plan) as unknown as Creative;
    if(saved.version!==1||saved.rightsAttested!==true||!saved.manifest||digest(saved.manifest)!==digest(job.manifest)||plan.version!==1||plan.kind!=="creative_draft"||plan.status!=="not_approved"||typeof plan.kitId!=="string"||!UUID.test(plan.kitId)||typeof plan.briefRevision!=="string"||!Object.hasOwn(PRODUCTS,plan.productKey)||!Array.isArray(plan.channels)||!plan.channels.length||plan.channels.some(c=>!APPROVAL_CHANNELS.includes(c))||new Set(plan.channels).size!==plan.channels.length||typeof plan.selectedHook?.text!=="string"||typeof plan.caption!=="string"||typeof plan.selectedFact!=="string"||typeof plan.cta!=="string"||typeof plan.destination!=="string"||![30,60].includes(plan.durationSec))throw new Error("Original render draft is invalid");
    const {data:kit,error:kError}=await db.from("brand_kits").select("metadata,updated_at").eq("id",plan.kitId).eq("user_id",owner).maybeSingle();
    const profile=readProfile(kit?.metadata);
    if(kError||!kit||kit.updated_at!==plan.briefRevision||!profile||reviewIssues(profile,catalog).length||profile.productKey!==plan.productKey||profile.language!==plan.language||profile.release!==plan.release||profile.goal!==plan.goal||profile.cta!==plan.cta||profile.destination!==plan.destination||!profile.facts.split(/\r?\n/).map(s=>s.trim()).includes(plan.selectedFact))throw new Error("Product brief changed or is not ready; regenerate the reel");
    if(typeof plan.calendarDate!=="string"||!validDate(plan.calendarDate))throw new Error("Invalid original calendar date");
    const item=buildCalendar(profile,plan.calendarDate,plan.channels).find(i=>i.theme===plan.theme&&i.format===plan.format);
    if(!item)throw new Error("Original calendar concept is invalid");
    const rebuilt=buildCreative({profile,item:{...item,date:plan.calendarDate},kitId:plan.kitId,revision:plan.briefRevision,duration:plan.durationSec,hookId:plan.selectedHook.id,fact:plan.selectedFact});
    if(digest(rebuilt)!==digest(plan))throw new Error("Original creative no longer matches the server-generated plan");
    const meta=technical(job);
    if(meta.width!==1080||meta.height!==1920||typeof meta.fps!=="number"||Math.abs(meta.fps-30)>0.05||meta.codec!=="h264"||typeof meta.duration!=="number"||Math.abs(meta.duration-plan.durationSec)>0.15||typeof meta.bytes!=="number"||meta.bytes<=0)throw new Error("Render metadata does not meet the technical requirements");
    const binding:Binding={jobId:job.id,projectId:job.project_id,outputPath:job.output_path!,leaseId:job.lease_id!,completedAt:job.completed_at!,kitId:plan.kitId,briefRevision:plan.briefRevision,briefDigest:digest({plan,manifest:job.manifest}),productKey:plan.productKey,destination:plan.destination,allowedChannels:[...plan.channels] as Channel[]};
    // The project plan is an editable source, not authority; freeze its fingerprint at first submit.
    if(current&&!sameBinding(current.binding,binding))throw new Error("Render source changed after review; create a new render");
    const suggestions:Packet={platforms:plan.channels.map(channel=>({channel,title:plan.selectedHook.text.slice(0,100),caption:plan.caption.slice(0,1800),hashtags:[]})),scheduledAt:null};
    return {binding,suggestions,summary:{product:PRODUCTS[plan.productKey],release:plan.release,goal:plan.goal,language:plan.language,selectedFact:plan.selectedFact,cta:plan.cta,destination:plan.destination,theme:plan.theme,calendarDate:plan.calendarDate}};
  };
  const objectExists=async()=>{
    const {data:objects,error:storageError}=await db.storage.from("professional-renders").list(owner+"/"+job.id,{limit:20});
    if(storageError)return false;
    return (objects??[]).some((o:{name:string;metadata?:{size?:number;mimetype?:string}})=>o.name===job.lease_id+".mp4"&&Number(o.metadata?.size)===Number(obj(job.output_metadata).bytes)&&o.metadata?.mimetype==="video/mp4");
  };
  if(typeof action==="string"&&action.startsWith("schedule-"))return marketingSchedule(db,owner,body,job,current,context,objectExists,execution);
  if(typeof action==="string"&&action.startsWith("approval-publish-"))return marketingPublish(db,owner,body,job,current,context,objectExists,execution);
  if(action==="approval-campaign-record"||action==="approval-campaign-remove")return marketingCampaignMeasurement(db,owner,body,job,current,context,objectExists,execution);
  if(action==="approval-acceptance"||action==="approval-live-pilot"){
    const live=action==="approval-live-pilot";
    if(live&&(execution!=="manual"||body.confirmReadOnly!==true))return fail("Explicit manual read-only verification required",403);
    const report=await inspectAcceptance({jobId:job.id,review:current,dryRun:obj(job.output_metadata).hq_dry_run,validateSource:context,objectExists,
      destinationsCurrent:record=>current?storedDestinationsCurrent(db,owner,record,current):Promise.resolve(false)});
    let liveReport:LivePilotReport|null=null;
    if(live){
      if(report.outcome!=="simulation-verified"||!current||body.expectedReviewRevision!==report.reviewRevision||body.expectedScheduleRevision!==report.scheduleRevision)return fail("Refresh current successful simulation first",409);
      const record=readDryRun(obj(job.output_metadata).hq_dry_run);
      const destination=record?.destinations.find(d=>d.channel===body.channel);
      if(!destination||!record||Date.parse(record.dueAt)>Date.now())return fail("Select an exact due approved destination",409);
      const result=await verifyPilotDestination(db,owner,destination);
      const recheck=await inspectAcceptance({jobId:job.id,review:current,dryRun:obj(job.output_metadata).hq_dry_run,validateSource:context,objectExists,destinationsCurrent:r=>storedDestinationsCurrent(db,owner,r,current!)});
      if(recheck.outcome!=="simulation-verified")return fail("Workflow or account changed during verification; refresh",409);
      liveReport={version:1,mode:"read-only",jobId:job.id,channel:destination.channel,checkedAt:new Date().toISOString(),reviewRevision:report.reviewRevision,scheduleRevision:report.scheduleRevision,identityStatus:result.status,detail:result.message,missing:result.missing,tracking:trackingFromDestination(current.binding.destination,current.binding.productKey,current.binding.kitId)?"tagged":"not-tagged",controlledPublishingEnabled:enabledChannels(process.env).includes(destination.channel),actualPublishingAuthorized:false,attributionVerified:false,writeTested:false};
    }
    // Reject a report if protected approval/simulation or output identity changed during inspection.
    const {data:latest,error:latestError}=await query().eq("id",job.id).maybeSingle();
    const latestJob=latest as Job|null;
    if(latestError||!latestJob||!outputMatches(latestJob,owner)||latestJob.output_path!==job.output_path||latestJob.completed_at!==job.completed_at||
      digest(obj(latestJob.output_metadata).hq_approval??null)!==digest(obj(job.output_metadata).hq_approval??null)||
      digest(obj(latestJob.output_metadata).hq_dry_run??null)!==digest(obj(job.output_metadata).hq_dry_run??null)||
      digest(technical(latestJob))!==digest(technical(job)))return fail("Render or workflow changed during inspection; refresh",409);
    return liveReport?ok({liveReport}):ok({report});
  }
  if(action==="approval-detail"){
    let source:Awaited<ReturnType<typeof context>>|null=null,blocker="";
    try{source=await context();}catch(e){blocker=e instanceof Error?e.message:"Brief unavailable";}
    let url:string|undefined;
    if(await objectExists()){
      const signed=await db.storage.from("professional-renders").createSignedUrl(job.output_path,900);
      url=signed.data?.signedUrl;
    }
    if(!url)blocker=blocker||"Verified render object is unavailable";
    return ok({jobId:job.id,completedAt:job.completed_at,metadata:technical(job),review:current,source,blocker,url});
  }
  const actions:Record<string,Decision>={"approval-submit":"submit","approval-approve":"approve","approval-request-changes":"request_changes","approval-reject":"reject","approval-revoke":"revoke"};
  if(typeof action!=="string"||!Object.hasOwn(actions,action))return fail("Unknown approval action");
  const decision=actions[action];
  if(typeof body.expectedRevision!=="number"||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)return fail("Invalid review revision");
  if(body.expectedRevision!==(current?.revision??0))return fail("Review changed; reload before deciding",409);
  let binding:Binding;
  if(decision==="submit"||decision==="approve"){
    try{binding=(await context()).binding;}catch(e){return fail(e instanceof Error?e.message:"Review source unavailable",409);}
    if(!await objectExists())return fail("Verified output not available",409);
  }else{
    if(!current)return fail("No review exists",409);
    binding=current.binding;
  }
  let next:Review;
  try{next=applyReview(current,binding,decision,body.expectedRevision,{packet:body.packet,checks:body.checks,note:body.note},owner,Date.now());}
  catch(e){return fail(e instanceof Error?e.message:"Review transition rejected",409);}
  // Atomic optimistic CAS: one update can advance a given revision; preserve worker metadata.
  let update=db.from("professional_render_jobs").update({output_metadata:{...obj(job.output_metadata),hq_approval:next}})
    .eq("id",job.id).eq("user_id",owner).eq("status","completed").eq("output_path",job.output_path).eq("lease_id",job.lease_id).eq("completed_at",job.completed_at);
  update=current?update.eq("output_metadata->hq_approval->>revision",String(current.revision)):update.is("output_metadata->hq_approval",null);
  try{update=performanceRevisionGuard(scheduleRevisionGuard(update,job.output_metadata),job.output_metadata);}catch{return fail("Invalid protected dry-run record",409);}
  const {data:updated,error:writeError}=await update.select("id").maybeSingle();
  if(writeError)return fail("Could not save review; reload before retrying",503);
  if(!updated)return fail("Review changed concurrently; reload before deciding",409);
  return ok({review:next});
}



