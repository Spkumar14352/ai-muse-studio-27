import { readMeasurement, trackingFromDestination, type PilotRow } from "../../../hq/src/marketing-operation.ts";
import { readPublication } from "../../../hq/src/marketing-publish.ts";
// No provider API, posting, token access or paid calls.
import { APPROVAL_CHANNELS, checksComplete, reviewState, type Review } from "../../../hq/src/marketing-approval.ts";
import { applyPerformance, createSnapshot, readPerformance, type PerformanceRecord } from "../../../hq/src/marketing-performance.ts";
import { isCurrent, readDryRun } from "../../../hq/src/marketing-schedule.ts";
import { UUID, isMarketingManifest } from "../../../hq/src/marketing-render.ts";
import { PRODUCTS } from "../../../hq/src/marketing-profile.ts";
import type { Channel } from "../../../hq/src/campaign-intelligence.ts";
import { approvalDigest, scheduleRevisionGuard } from "./marketing-schedule.server.ts";
import { performanceRevisionGuard } from "./performance-guard.server.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
type Job={id:string;project_id:string;manifest:unknown;status:string;output_path:string;lease_id:string;completed_at:string;output_metadata:unknown};
const ok=(body:object)=>({status:200,body:{ok:true,...body}});
const fail=(error:string,status=400)=>({status,body:{ok:false,error}});
function matches(job:Job,owner:string){
 return UUID.test(owner)&&UUID.test(job.id)&&UUID.test(job.project_id)&&UUID.test(job.lease_id)&&job.status==="completed"&&Number.isFinite(Date.parse(job.completed_at))&&
   job.output_path===owner+"/"+job.id+"/"+job.lease_id+".mp4"&&isMarketingManifest(job.manifest,owner,job.project_id);
}
function readReview(job:Job):Review|null{
 const r=reviewState(obj(job.output_metadata).hq_approval);
 if(r&&(!Object.hasOwn(PRODUCTS,r.binding.productKey)||r.binding.jobId!==job.id||r.binding.projectId!==job.project_id||r.binding.leaseId!==job.lease_id||
    r.binding.outputPath!==job.output_path||r.binding.completedAt!==job.completed_at||!Array.isArray(r.packet.platforms)||r.packet.platforms.some(p=>!APPROVAL_CHANNELS.includes(p.channel))||
    r.status==="approved"&&!checksComplete(r.checks)))throw new Error("Invalid approval binding");
 return r;
}
export function analyticsRow(job:Job,owner:string):PilotRow|null{
 if(!matches(job,owner))return null;
 let review:Review|null=null,performance:PerformanceRecord|null=null,invalid=false,dryRunStatus="none",attempts=0,automatic=false;
 try{review=readReview(job);}catch{invalid=true;}
 try{performance=readPerformance(obj(job.output_metadata).hq_performance);}catch{invalid=true;}
 try{
  const r=readDryRun(obj(job.output_metadata).hq_dry_run);
  if(r){const current=isCurrent(r,review,review?approvalDigest(review):"");dryRunStatus=current?r.status:"stale";attempts=r.attempts;automatic=current&&r.automatic===true;}
 }catch{invalid=true;dryRunStatus="invalid";}
 let measurement:PilotRow["measurement"]=null,publication:PilotRow["publication"]=[];
 try{measurement=readMeasurement(obj(job.output_metadata).hq_campaign_measurement);}catch{invalid=true;}
 try{publication=(readPublication(obj(job.output_metadata).hq_publication)?.entries??[]).map(({channel,state,updatedAt,approvalRevision,options})=>({channel,state,updatedAt,approvalRevision,options}));}catch{invalid=true;}
 const tracking=review?trackingFromDestination(review.binding.destination,review.binding.productKey,review.binding.kitId):null;
 const measurementCurrent=!!measurement&&!measurement.removed&&!invalid&&review?.status==="approved"&&measurement.approvalRevision===review.revision&&tracking?.campaign===measurement.campaign&&tracking.destination===measurement.destination&&measurement.from>=tracking.start&&measurement.to<=tracking.end&&!!performance?.entries.some(e=>e.postKey===measurement!.postKey&&e.approvalRevision===review!.revision);
 return {tracking,publication,measurement,measurementCurrent,id:job.id,completedAt:job.completed_at,productKey:review?.binding.productKey??null,approvalStatus:review?.status??"unreviewed",reviewRevision:review?.revision??0,
  channels:review?.packet.platforms.map(p=>p.channel)??[],dryRunStatus,automatic,attempts,performance:performance?{revision:performance.revision,entries:performance.entries}:null,invalid};
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingAnalytics(db:any,owner:string,body:Record<string,unknown>){
 const query=()=>db.from("professional_render_jobs").select("id,project_id,manifest,status,output_path,lease_id,completed_at,output_metadata").eq("user_id",owner).eq("status","completed");
 if(body.action==="analytics-list"){
  const days=body.days;
  if(days!==30&&days!==90&&days!==180)return fail("Invalid date range");
  const since=new Date(Date.now()-days*86400000).toISOString();
  const {data,error}=await query().gte("completed_at",since).order("completed_at",{ascending:false}).limit(301);
  if(error)return fail("Analytics unavailable",503);
  const raw=(data??[]) as Job[];
  return ok({pilotVersion:1,rows:raw.slice(0,300).map(j=>analyticsRow(j,owner)).filter(Boolean),truncated:raw.length>300,since});
 }
 if(!["analytics-record","analytics-remove"].includes(String(body.action))||typeof body.jobId!=="string"||!UUID.test(body.jobId))return fail("Invalid analytics action");
 const {data,error}=await query().eq("id",body.jobId).maybeSingle();
 if(error)return fail("Render unavailable",503);
 const job=data as Job|null;
 if(!job||!matches(job,owner))return fail("Owned completed HQ render not found",404);
 let review:Review|null,current:PerformanceRecord|null;
 try{review=readReview(job);current=readPerformance(obj(job.output_metadata).hq_performance);}catch{return fail("Invalid protected record",409);}
 if(body.expectedPerformanceRevision!==(current?.revision??0)||body.expectedReviewRevision!==(review?.revision??0))return fail("Reported metrics or approval changed; refresh",409);
 const action=body.action==="analytics-record"?"record":"remove";
 let next:PerformanceRecord;
 try{
  if(action==="record"&&review?.status!=="approved")return fail("Current approval required to report an external post",409);
  const snapshot=action==="record"?createSnapshot(body.snapshot,review!.packet.platforms.map(p=>p.channel),review!.revision,job.completed_at,Date.now()):null;
  const channel=snapshot?.channel??body.channel as Channel;
  next=applyPerformance(current,action,channel,snapshot,Date.now());
 }catch(e){return fail(e instanceof Error?e.message:"Invalid metrics",409);}
 let update=db.from("professional_render_jobs").update({output_metadata:{...obj(job.output_metadata),hq_performance:next}})
   .eq("id",job.id).eq("user_id",owner).eq("status","completed").eq("output_path",job.output_path).eq("lease_id",job.lease_id).eq("completed_at",job.completed_at);
 update=review?update.eq("output_metadata->hq_approval->>revision",String(review.revision)):update.is("output_metadata->hq_approval",null);
 try{update=performanceRevisionGuard(scheduleRevisionGuard(update,job.output_metadata),job.output_metadata);}catch{return fail("Invalid protected record",409);}
 const {data:updated,error:writeError}=await update.select("id").maybeSingle();
 if(writeError)return fail("Could not save metrics",503);
 if(!updated)return fail("Render state changed concurrently; refresh and retry",409);
 return ok({record:next});
}
