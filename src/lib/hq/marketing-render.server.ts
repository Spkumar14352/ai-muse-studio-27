import { buildCalendar, CHANNELS, validDate, type Channel } from "../../../hq/src/campaign-intelligence";
import { buildCreative, type Duration, type Hook } from "../../../hq/src/creative-orchestration";
import { readProfile, reviewIssues, type Catalog } from "../../../hq/src/marketing-profile";
import { isMarketingManifest, mediaPath, renderManifest, UUID, type RenderMedia } from "../../../hq/src/marketing-render";
import { proRenderManifest } from "@/lib/pro-render-manifest";

const ACTIVE = ["queued","preparing_assets","rendering","encoding","validating","uploading"];
type Reply = { body: Record<string,unknown>; status: number };
const ok = (body: Record<string,unknown> = {}, status=200): Reply => ({body:{ok:true,...body},status});
const fail = (error:string,status=400): Reply => ({body:{ok:false,error},status});
const enabled = () => process.env.HQ_MARKETING_RENDER_ENABLED==="true" && process.env.VIDEO_SERVER_RENDER_ENABLED==="true";

// Called only after HQ authentication and admin role verification. All service-role queries are owner scoped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingRender(db:any, owner:string, body:Record<string,unknown>, catalog:Pick<Catalog,"businesses"|"products">):Promise<Reply> {
  const action=body.action;
  const online=async()=>{
    if(!enabled())return false;
    const {data,error}=await db.from("professional_render_workers").select("id").gte("seen_at",new Date(Date.now()-45_000).toISOString()).limit(1);
    return !error&&!!data?.length;
  };
  if(action==="render-availability") return ok({enabled:enabled(),available:await online()});
  const queryJobs=()=>db.from("professional_render_jobs").select("id,project_id,manifest,status,progress,output_path,output_metadata,created_at").eq("user_id",owner);
  type Job = {id:string;project_id:string;manifest:unknown;status:string;progress:number;output_path:string|null;output_metadata:unknown;created_at:string};
  const safeJob=(j:Job)=>{
    const metadata=j.output_metadata&&typeof j.output_metadata==="object"&&!Array.isArray(j.output_metadata)?{...j.output_metadata as Record<string,unknown>}:j.output_metadata;
    if(metadata&&typeof metadata==="object"&&!Array.isArray(metadata))delete (metadata as Record<string,unknown>).hq_approval;
    return {id:j.id,projectId:j.project_id,status:j.status,progress:j.progress,metadata,createdAt:j.created_at};
  };
  if(action==="render-list"){
    const {data,error}=await queryJobs().order("created_at",{ascending:false}).limit(100);
    if(error)return fail("Could not load render history",503);
    const jobs=((data??[]) as Job[]).filter(j=>isMarketingManifest(j.manifest,owner,j.project_id)).map(safeJob);
    return ok({jobs});
  }
  const projectId=body.projectId;
  if(typeof projectId!=="string"||!UUID.test(projectId))return fail("Invalid project ID");
  const findJob=async()=>{
    const {data,error}=await queryJobs().eq("project_id",projectId).order("created_at",{ascending:false}).limit(5);
    if(error)throw new Error("Render lookup failed");
    return ((data??[]) as Job[]).find(j=>isMarketingManifest(j.manifest,owner,projectId));
  };
  const describe=async(job:Job)=>{
    const path=job.output_path;
    const url=job.status==="completed"&&path?.startsWith(owner+"/")?(await db.storage.from("professional-renders").createSignedUrl(path,900)).data?.signedUrl:undefined;
    return ok({job:{...safeJob(job),url}});
  };
  if(action==="render-status"||action==="render-cancel"||action==="render-retry"){
    let job=await findJob();
    if(!job)return fail("Owned render not found; reservation may still be pending",404);
    if(action==="render-cancel"){
      const {error}=await db.from("professional_render_jobs").update({status:"cancelled",lease_id:null}).eq("id",job.id).eq("user_id",owner).in("status",ACTIVE);
      if(error)return fail("Could not cancel render",503);
    }
    if(action==="render-retry"){
      if(!await online())return fail("Render worker unavailable",503);
      if(!["failed","cancelled"].includes(job.status))return fail("Only failed or cancelled jobs can be retried",409);
      const {data,error}=await db.rpc("queue_professional_render",{owner_id:owner,project:null,spec:null,retry_id:job.id});
      if(error||!data||data.error)return fail("Retry rejected by existing queue",409);
    }
    job=await findJob();
    return job?describe(job):fail("Render not found",404);
  }
  if(action!=="render-submit")return fail("Unknown render action");
  const prior=await findJob();
  if(prior)return describe(prior); // Lost response: return the same existing job, not a second queue entry.
  if(!await online())return fail("HQ rendering disabled or no worker online",503);
  const {kitId,revision,start,day,duration,hookId,fact,channels,media,rights,production}=body;
  if(typeof kitId!=="string"||!UUID.test(kitId)||typeof revision!=="string"||typeof start!=="string"||!validDate(start)||typeof day!=="number"||!Number.isInteger(day)||day<1||day>30||![30,60].includes(duration as number)||!["question","relatable","curiosity"].includes(hookId as string)||typeof fact!=="string"||!Array.isArray(channels)||!channels.length||channels.some(c=>!CHANNELS.includes(c as Channel))||!Array.isArray(media)||rights!==true)return fail("Invalid creative inputs");
  const {data:kit,error:kitError}=await db.from("brand_kits").select("metadata,updated_at").eq("id",kitId).eq("user_id",owner).maybeSingle();
  if(kitError||!kit)return fail("Owned brand kit not found",404);
  if(kit.updated_at!==revision)return fail("Brief changed; regenerate creative",409);
  const profile=readProfile(kit.metadata);
  if(!profile||reviewIssues(profile,catalog).length)return fail("Complete valid product brief");
  let plan,manifest;
  try {
    const item=buildCalendar(profile,start,channels as Channel[])[day-1];
    plan=buildCreative({profile,item,kitId,revision,duration:duration as Duration,hookId:hookId as Hook["id"],fact});
    manifest=proRenderManifest.parse(renderManifest(owner,projectId,plan,media as RenderMedia[],true,production));
  } catch(e){return fail(e instanceof Error?e.message:"Invalid render manifest");}
  // Confirm exact write-once objects exist with declared media type and byte count.
  const prefix=owner+"/hq-marketing/"+projectId;
  const {data:objects,error:storageError}=await db.storage.from("professional-render-inputs").list(prefix,{limit:20});
  if(storageError)return fail("Could not verify uploads",503);
  for(const m of media as RenderMedia[]){
    const name=mediaPath(owner,projectId,m).split("/").at(-1);
    const object=(objects??[]).find((o:{name:string})=>o.name===name);
    if(!object||Number(object.metadata?.size)!==m.size||object.metadata?.mimetype!==m.mime)return fail("Missing or mismatched uploaded scene media");
  }
  // Existing projects PK is the persistent one-shot reservation. Only the successful insert
  // may queue. Never automatically repeat a reservation after an ambiguous failure.
  const {error:reservationError}=await db.from("projects").insert({id:projectId,user_id:owner,title:"HQ render draft · "+plan.theme,format:"promo_video",content_type:"promo_video",status:"draft",aspect_ratio:"9:16",duration_sec:plan.durationSec,language:plan.language,metadata:{hqMarketingRender:{version:1,plan,rightsAttested:true,manifest} }});
  if(reservationError){
    const existing=await findJob();
    return existing?describe(existing):fail("Render reservation already exists or could not be saved. Check history before creating another attempt.",409);
  }
  const {data,error}=await db.rpc("queue_professional_render",{owner_id:owner,project:projectId,spec:manifest});
  if(error||!data||data.error)return fail("Queue did not confirm submission. Reservation retained; check history before any new attempt.",503);
  const job=await findJob();
  return job?describe(job):ok({projectId,status:"queued"},202);
}
