// Intentionally does not import any social publishing adapter, credentials or provider client.
import { createHash } from "node:crypto";
import { performanceRevisionGuard } from "./performance-guard.server.ts";
import { advanceDryRun, canAutoRun, createDryRun, isCurrent, toggleAutomation, PLATFORM, readDryRun, requestedDestinations, type Destination, type DryRun } from "../../../hq/src/marketing-schedule.ts";
import { type Binding, type Review } from "../../../hq/src/marketing-approval.ts";
import { workerAvailableFor } from "./dry-run-worker-config.server.ts";
import { isSocialPlatform, missingScopes, storedStatus } from "./social-account-probe.server.ts";

type Reply={body:Record<string,unknown>;status:number};
const ok=(body:Record<string,unknown>):Reply=>({body:{ok:true,...body},status:200});
const fail=(error:string,status=400):Reply=>({body:{ok:false,error},status});
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
export const approvalDigest=(r:Review)=>createHash("sha256").update(JSON.stringify(canonical({revision:r.revision,binding:r.binding,packet:r.packet,checks:r.checks}))).digest("hex");
type Account={id:string;platform:string;account_id:string|null;account_label:string|null;status:string;expires_at:string|null;scopes:string[];metadata:unknown};
type Provider={provider:string;enabled:boolean;client_id:string|null;client_secret_encrypted:string|null;client_secret_iv:string|null};
const provider=(p:string)=>p==="youtube"?"google":"meta";
function eligible(a:Account,providers:Provider[],now:number){
  const config=providers.find(p=>p.provider===provider(a.platform));
  return isSocialPlatform(a.platform)&&!!a.account_id&&storedStatus(a,now)==="unverified"&&obj(a.metadata).scope_source==="provider-response"&&
    !missingScopes(a.platform,a.scopes??[]).length&&!!config?.enabled&&!!config.client_id&&!!config.client_secret_encrypted&&!!config.client_secret_iv&&
    (process.env.OAUTH_TOKEN_ENCRYPTION_KEY?.length??0)>=32;
}
// Reuse the existing protected completed-render record. Both approval and dry-run writers
// compare BOTH revisions, so either concurrent writer loses rather than overwriting the other.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function scheduleRevisionGuard(query:any,meta:unknown){
  const r=readDryRun(obj(meta).hq_dry_run);
  return r?query.eq("output_metadata->hq_dry_run->>revision",String(r.revision)):query.is("output_metadata->hq_dry_run",null);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ownedAccounts(db:any,owner:string):Promise<{accounts:Account[];providers:Provider[]}>{
  const [a,p]=await Promise.all([
    db.from("platform_connections").select("id,platform,account_id,account_label,status,expires_at,scopes,metadata").eq("user_id",owner).in("platform",["youtube","facebook","instagram"]),
    db.from("oauth_provider_configs").select("provider,enabled,client_id,client_secret_encrypted,client_secret_iv").in("provider",["google","meta"]),
  ]);
  if(a.error||p.error)throw new Error("Social account records unavailable");
  return {accounts:a.data??[],providers:p.data??[]};
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function scheduleOptions(db:any,owner:string):Promise<Reply>{
  try{
    const {accounts,providers}=await ownedAccounts(db,owner);
    return ok({workerEnabled:workerAvailableFor(owner),accounts:accounts.map(a=>({id:a.id,platform:a.platform,label:a.account_label??"Unnamed account",eligible:eligible(a,providers,Date.now())}))});
  }catch{return fail("Social account records unavailable",503);}
}
// Read-only recheck, shares exact eligibility rules with the actual simulation.
export async function storedDestinationsCurrent(db:any,owner:string,record:DryRun,review:Review):Promise<boolean>{
  const channels=review.packet.platforms.map(p=>p.channel);
  if(record.destinations.length!==channels.length||channels.some(channel=>!record.destinations.some(d=>d.channel===channel)))return false;
  const {accounts,providers}=await ownedAccounts(db,owner);
  const now=Date.now();
  return record.destinations.every(d=>{
    const a=accounts.find(x=>x.id===d.connectionId&&x.platform===PLATFORM[d.channel]);
    return !!a&&a.account_id===d.accountId&&eligible(a,providers,now);
  });
}
type Job={id:string;output_path:string|null;lease_id:string|null;completed_at:string|null;output_metadata:unknown};
type Context=()=>Promise<{binding:Binding}>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingSchedule(db:any,owner:string,body:Record<string,unknown>,job:Job,review:Review|null,context:Context,objectExists:()=>Promise<boolean>,execution:"manual"|"worker"="manual"):Promise<Reply>{
  let previous:DryRun|null;
  try{previous=readDryRun(obj(job.output_metadata).hq_dry_run);}catch{return fail("Invalid protected dry-run record",409);}
  const currentDigest=review?approvalDigest(review):"";
  if(body.expectedScheduleRevision!==(previous?.revision??0)||body.expectedReviewRevision!==(review?.revision??0))return fail("Approval or dry-run changed; refresh before continuing",409);
  const action=body.action;
  const now=Date.now();
  const actor=execution==="worker"?"automatic-dry-run":owner;
  if(execution==="worker"&&(!workerAvailableFor(owner)||action!=="schedule-run"&&action!=="schedule-auto-disable"))return fail("Dry-run worker paused",409);
  let next:DryRun;
  try{
    if(action==="schedule-auto-enable"||action==="schedule-auto-disable"){
      if(!previous)return fail("No dry-run record",404);
      const enable=action==="schedule-auto-enable";
      if(enable&&(!workerAvailableFor(owner)||!isCurrent(previous,review,currentDigest)))return fail("Worker is disabled or approval changed",409);
      next=toggleAutomation(previous,enable,actor,now);
    }else if(action==="schedule-cancel"){
      if(!previous)return fail("No dry-run record",404);
      next=advanceDryRun(previous,"cancel",owner,now,"Cancelled; no social post created");
    }else if(action==="schedule-create"||action==="schedule-run"){
      if(!review||review.status!=="approved")return fail("Current approval required",409);
      if(action==="schedule-run"){
        if(!previous||!isCurrent(previous,review,currentDigest))return fail("Approval changed; this dry-run is invalidated",409);
        if(!["queued","blocked"].includes(previous.status))return fail("Dry-run already final",409);
        if(now<Date.parse(previous.dueAt))return fail("Approved publishing time has not arrived",409);
        if(previous.attempts>=5)return fail("Dry-run attempt limit reached",409);
        if(execution==="worker"&&!canAutoRun(previous,now))return fail("Automatic dry-run is not due or paused",409);
      }
      let binding:Binding;
      try{binding=(await context()).binding;if(!await objectExists())throw new Error("Verified render object not available");}
      catch{
        if(action==="schedule-create")return fail("Approval source or render is no longer valid",409);
        next=advanceDryRun(previous!,"block",actor,now,"Approval source or render no longer valid");
        return save(next);
      }
      let accounts:Account[],providers:Provider[];
      try{({accounts,providers}=await ownedAccounts(db,owner));}catch{
        if(execution==="worker"&&previous){next=advanceDryRun(previous,"block",actor,now,"Account records temporarily unavailable");return save(next);}
        return fail("Account records unavailable; retry later",503);
      }
      const selected=action==="schedule-create"?requestedDestinations(body.destinations,review):previous!.destinations;
      const destinations:Destination[]=[];
      for(const d of selected){
        const account=accounts.find(a=>a.id===d.connectionId&&a.platform===PLATFORM[d.channel]);
        if(!account||!eligible(account,providers,now)||("accountId" in d&&account.account_id!==d.accountId)){
          if(action==="schedule-create")return fail("An owned, matching account with recorded grants is required for every approved platform",409);
          next=advanceDryRun(previous!,"block",actor,now,"Destination unavailable, changed or requires reconnection");
          return save(next);
        }
        destinations.push({channel:d.channel,connectionId:account.id,accountId:account.account_id!,label:account.account_label??"Unnamed account"});
      }
      next=action==="schedule-create"?createDryRun(previous,review,binding,currentDigest,destinations,owner,now):
        advanceDryRun(previous!,"simulate",actor,now,"Dry-run passed stored-account and approved-content checks; no post or provider request was made");
    }else return fail("Unknown dry-run action");
  }catch(e){return fail(e instanceof Error?e.message:"Dry-run rejected",409);}
  return save(next);
  async function save(record:DryRun):Promise<Reply>{
    if(execution==="worker"&&!workerAvailableFor(owner))return fail("Dry-run worker paused",409);
    let update=db.from("professional_render_jobs").update({output_metadata:{...obj(job.output_metadata),hq_dry_run:record}})
      .eq("id",job.id).eq("user_id",owner).eq("status","completed").eq("output_path",job.output_path).eq("lease_id",job.lease_id).eq("completed_at",job.completed_at);
    update=review?update.eq("output_metadata->hq_approval->>revision",String(review.revision)):update.is("output_metadata->hq_approval",null);
    try{update=performanceRevisionGuard(scheduleRevisionGuard(update,job.output_metadata),job.output_metadata);}catch{return fail("Invalid protected record",409);}
    const {data,error}=await update.select("id").maybeSingle();
    if(error)return fail("Could not store dry-run result",503);
    if(!data)return fail("Approval or dry-run changed concurrently; refresh",409);
    return ok({record});
  }
}


