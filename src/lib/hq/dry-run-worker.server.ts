// Dedicated, owner-scoped simulation worker. Never imports social publish adapters or AI clients.
import { marketingApproval } from "./marketing-approval.server.ts";
import { approvalDigest } from "./marketing-schedule.server.ts";
import { workerAvailableFor } from "./dry-run-worker-config.server.ts";
import { canAutoRun, isCurrent, readDryRun, type DryRun } from "../../../hq/src/marketing-schedule.ts";
import { reviewState } from "../../../hq/src/marketing-approval.ts";
import type { Catalog } from "../../../hq/src/marketing-profile.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
type Candidate={id:string;output_metadata:unknown};
type Summary={mode:"dry-run";scanned:number;simulated:number;blocked:number;paused:number;skipped:number;errors:number};
const empty=():Summary=>({mode:"dry-run",scanned:0,simulated:0,blocked:0,paused:0,skipped:0,errors:0});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function runDryRunWorker(db:any,owner:string):Promise<Summary>{
  const summary=empty();
  if(!workerAvailableFor(owner))return summary;
  const {data:admin,error:roleError}=await db.rpc("has_role",{_user_id:owner,_role:"admin"});
  if(roleError||admin!==true)throw new Error("Worker owner is not an administrator");
  const started=Date.now();
  const {data,error}=await db.from("professional_render_jobs").select("id,output_metadata")
    .eq("user_id",owner).eq("status","completed")
    .eq("output_metadata->hq_dry_run->>mode","dry-run")
    .eq("output_metadata->hq_dry_run->>automatic","true")
    .in("output_metadata->hq_dry_run->>status",["queued","blocked"])
    .lte("output_metadata->hq_dry_run->>nextAttemptAt",new Date(started).toISOString())
    .order("completed_at",{ascending:true}).limit(10);
  if(error)throw new Error("Could not load due dry-runs");
  const candidates=(data??[]) as Candidate[];
  summary.scanned=candidates.length;
  if(!candidates.length)return summary;
  const [businesses,products,mappings]=await Promise.all([
    db.from("hq_businesses").select("id,name,status").order("name"),
    db.from("pxs_products").select("id,name").order("name"),
    db.from("hq_product_business").select("product_id,business_id"),
  ]);
  if(businesses.error||products.error||mappings.error)throw new Error("Product registry unavailable");
  const map=new Map<string,string>(((mappings.data??[]) as {product_id:string;business_id:string}[]).map(r=>[r.product_id,r.business_id]));
  const catalog={businesses:(businesses.data??[]) as Catalog["businesses"],products:((products.data??[]) as {id:string;name:string}[]).map(r=>({id:r.id,name:r.name,businessId:map.get(r.id)??"prodx-digital"}))};
  for(const job of candidates){
    if(!workerAvailableFor(owner)||Date.now()-started>20_000)break;
    try{
      const meta=obj(job.output_metadata);
      const record=readDryRun(meta.hq_dry_run);
      const review=reviewState(meta.hq_approval);
      if(!record||!canAutoRun(record,Date.now())){summary.skipped++;continue;}
      const valid=isCurrent(record,review,review?approvalDigest(review):"");
      // A changed approval pauses the old automatic record instead of repeatedly retrying it.
      const result=await marketingApproval(db,owner,{action:valid?"schedule-run":"schedule-auto-disable",jobId:job.id,
        expectedReviewRevision:review?.revision??0,expectedScheduleRevision:record.revision},catalog,"worker");
      if(result.status===409||result.status===404){summary.skipped++;continue;}
      if(result.status!==200){summary.errors++;continue;}
      const next=result.body.record as DryRun;
      if(!valid)summary.paused++;
      else if(next.status==="simulated")summary.simulated++;
      else if(next.status==="blocked")summary.blocked++;
      else summary.skipped++;
    }catch{summary.errors++;}
  }
  return summary;
}
