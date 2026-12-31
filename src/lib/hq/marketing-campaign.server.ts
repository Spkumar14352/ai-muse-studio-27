import { makeMeasurement, readMeasurement, trackingFromDestination, type CampaignMeasurement } from "../../../hq/src/marketing-operation.ts";
import type { Review } from "../../../hq/src/marketing-approval.ts";
import type { Profile } from "../../../hq/src/marketing-profile.ts";
import { readPerformance } from "../../../hq/src/marketing-performance.ts";
import { scheduleRevisionGuard } from "./marketing-schedule.server.ts";
import { performanceRevisionGuard } from "./performance-guard.server.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const fail=(error:string,status=409)=>({status,body:{ok:false,error}});
type Job={id:string;output_path:string|null;lease_id:string|null;completed_at:string|null;output_metadata:unknown};
// Owner-scoped completed render; cumulative destination dashboard observation, not payment verification.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingCampaignMeasurement(db:any,owner:string,body:Record<string,unknown>,job:Job,review:Review|null,context:()=>Promise<{summary:{goal:Profile["goal"];calendarDate:string}}>,objectExists:()=>Promise<boolean>,execution:"manual"|"worker"){
 if(execution!=="manual")return fail("Manual operator required",403);
 const meta=obj(job.output_metadata);let previous:CampaignMeasurement|null,next:CampaignMeasurement;
 try{
  previous=readMeasurement(meta.hq_campaign_measurement);
  if(body.expectedMeasurementRevision!==(previous?.revision??0)||body.expectedReviewRevision!==(review?.revision??0))return fail("Measurement or approval changed; refresh");
  if(body.action==="approval-campaign-remove"){
   if(!previous||previous.removed||body.confirm!==true)return fail("Confirm removal of the recorded observation");
   next={...previous,revision:previous.revision+1,removed:true,recordedAt:new Date().toISOString()};
  }else{
   if(review?.status!=="approved")return fail("Current approved reel required");
   const tracking=trackingFromDestination(review.binding.destination,review.binding.productKey,review.binding.kitId);
   if(!tracking)return fail("Approval has no matching pilot campaign link");
   const report=readPerformance(meta.hq_performance);
   const evidence=report?.entries.find(e=>e.postKey===body.postKey&&e.approvalRevision===review.revision&&review.packet.platforms.some(p=>p.channel===e.channel));
   if(!evidence)return fail("First record an actual external post in Marketing analytics");
   // Check all currently owned anchors for this exact tag; racing cross-job writers
   // may still create duplicates, which the reporting summary excludes.
   const {data:anchors,error:anchorError}=await db.from("professional_render_jobs").select("id,output_metadata").eq("user_id",owner).eq("status","completed").eq("output_metadata->hq_campaign_measurement->>campaign",tracking.campaign).limit(301);
   if(anchorError||!Array.isArray(anchors)||anchors.length>300)return fail("Campaign anchors unavailable; do not record",503);
   if(anchors.some((a:{id:string;output_metadata:unknown})=>a.id!==job.id&&!readMeasurement(obj(a.output_metadata).hq_campaign_measurement)?.removed))return fail("Another reel anchors this campaign; update or remove that observation");
   const source=await context();
   if(source.summary.calendarDate<tracking.start||source.summary.calendarDate>tracking.end)return fail("Approved creative date is outside the pilot campaign window");
   if(!await objectExists())return fail("Verified output missing");
   next=makeMeasurement(body.measurement,tracking,source.summary.goal,review.revision,evidence.postKey,previous,new Date());
  }
 }catch(e){return fail(e instanceof Error?e.message:"Invalid campaign observation");}
 let q=db.from("professional_render_jobs").update({output_metadata:{...meta,hq_campaign_measurement:next}}).eq("id",job.id).eq("user_id",owner).eq("status","completed").eq("output_path",job.output_path).eq("lease_id",job.lease_id).eq("completed_at",job.completed_at);
 q=review?q.eq("output_metadata->hq_approval->>revision",String(review.revision)):q.is("output_metadata->hq_approval",null);
 try{q=performanceRevisionGuard(scheduleRevisionGuard(q,meta),meta);}catch{return fail("Protected workflow changed or is in flight");}
 const {data,error}=await q.select("id").maybeSingle();
 if(error)return fail("Could not save observation",503);
 if(!data)return fail("Concurrent change; refresh");
 return {status:200,body:{ok:true,measurement:next}};
}
