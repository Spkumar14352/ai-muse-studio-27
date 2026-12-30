import { buildCalendar, CHANNELS, validDate, type Channel } from "../../../hq/src/campaign-intelligence";
import { buildCreative, type Duration, type Hook } from "../../../hq/src/creative-orchestration";
import { readProfile, reviewIssues, type Catalog } from "../../../hq/src/marketing-profile";
import { UUID } from "../../../hq/src/marketing-render";
import { mediaTasks, mediaMime, MEDIA_MIMES, MAX_AI_BYTES, type MediaRole } from "../../../hq/src/marketing-media";
import { voiceoverClipCredits } from "@/lib/tts-pricing";

type Reply={body:Record<string,unknown>;status:number};
const ok=(body:Record<string,unknown>):Reply=>({body:{ok:true,...body},status:200});
const fail=(error:string,status=400):Reply=>({body:{ok:false,error},status});
const enabled=()=>process.env.HQ_MARKETING_AI_ENABLED==="true"&&!!process.env.FAL_KEY;
const ROLES=["hook","problem","payoff","narration"];
type RecordMedia={version:1;kitId:string;revision:string;role:MediaRole;state:string;credits:number;selection:string};
type StoredProject={metadata?:{hqMarketingMedia?:RecordMedia}};
const BUCKET="professional-render-inputs";

// Called only by the authenticated, admin-only HQ route. No provider work on quote/status.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function marketingMedia(db:any,owner:string,body:Record<string,unknown>,catalog:Pick<Catalog,"businesses"|"products">,request:Request):Promise<Reply>{
  const action=body.action, id=body.requestId;
  const read=async()=>{
    const {data,error}=await db.from("projects").select("metadata").eq("user_id",owner).eq("id",id).maybeSingle();
    if(error)throw new Error("Could not look up generation record");
    const rec=(data as StoredProject|null)?.metadata?.hqMarketingMedia;
    return rec?.version===1&&ROLES.includes(rec.role)?rec:null;
  };
  const describe=async(rec:RecordMedia)=>{
    const prefix=owner+"/hq-marketing-ai/"+id;
    const {data,error}=await db.storage.from(BUCKET).list(prefix,{limit:10});
    if(error)return fail("Could not check generated media",503);
    for(const [mime,ext] of Object.entries(MEDIA_MIMES)){
      if(!mediaMime(rec.role,mime))continue;
      const name="asset."+ext;
      const found=(data??[]).find((o:{name:string;metadata?:{size?:number;mimetype?:string}})=>o.name===name&&o.metadata?.mimetype===mime&&Number(o.metadata?.size)>0&&Number(o.metadata?.size)<=MAX_AI_BYTES);
      if(!found)continue;
      const {data:signed,error:signError}=await db.storage.from(BUCKET).createSignedUrl(prefix+"/"+name,900);
      if(signError||!signed?.signedUrl)return fail("Could not sign generated asset",503);
      return ok({asset:{...rec,requestId:id,state:"ready",mime,url:signed.signedUrl}});
    }
    return ok({asset:{...rec,requestId:id,state:rec.state==="ready"?"needs_reconcile":rec.state}});
  };
  if(action==="media-status"){
    if(typeof id!=="string"||!UUID.test(id))return fail("Invalid generation ID");
    const rec=await read();
    return rec?describe(rec):fail("Owned generation record not found",404);
  }
  if(action!=="media-quote"&&action!=="media-generate")return fail("Unknown media action");
  const {kitId,revision,start,day,duration,hookId,fact,channels}=body;
  if(typeof kitId!=="string"||!UUID.test(kitId)||typeof revision!=="string"||typeof start!=="string"||!validDate(start)||typeof day!=="number"||!Number.isInteger(day)||day<1||day>30||![30,60].includes(duration as number)||!["question","relatable","curiosity"].includes(hookId as string)||typeof fact!=="string"||!Array.isArray(channels)||!channels.length||channels.some(c=>!CHANNELS.includes(c as Channel)))return fail("Invalid creative inputs");
  const {data:kit,error:kitError}=await db.from("brand_kits").select("metadata,updated_at").eq("id",kitId).eq("user_id",owner).maybeSingle();
  if(kitError||!kit)return fail("Owned kit not found",404);
  if(kit.updated_at!==revision)return fail("Brief changed; regenerate creative",409);
  const profile=readProfile(kit.metadata);
  if(!profile||reviewIssues(profile,catalog).length)return fail("Complete valid product brief");
  let plan;
  try{plan=buildCreative({profile,item:buildCalendar(profile,start,channels as Channel[])[day-1],kitId,revision,duration:duration as Duration,hookId:hookId as Hook["id"],fact});}
  catch{return fail("Invalid creative selection");}
  const {ACTION_COSTS}=await import("@/lib/credits-guard.server");
  const tasks=mediaTasks(plan).map(t=>({...t,credits:t.kind==="image"?ACTION_COSTS.image:voiceoverClipCredits(t.text.length,t.language)*ACTION_COSTS.tts_per_100_chars}));
  const selection=JSON.stringify({kitId,revision,start,day,duration,hookId,fact,channels:plan.channels});
  if(action==="media-quote")return ok({enabled:enabled(),tasks,selection});
  if(typeof id!=="string"||!UUID.test(id)||body.confirmed!==true||body.selection!==selection)return fail("Confirm the current quote with a new request ID");
  const task=tasks.find(t=>t.role===body.role);
  if(!task||body.credits!==task.credits)return fail("Quote changed; refresh before confirming",409);
  const prior=await read();
  if(prior)return prior.selection===selection&&prior.role===task.role?describe(prior):fail("Generation ID already used",409);
  if(!enabled())return fail("HQ AI media generation disabled or not configured",503);
  const rec:RecordMedia={version:1,kitId,revision,role:task.role,state:"reserved",credits:task.credits,selection};
  const {error:reservationError}=await db.from("projects").insert({id,user_id:owner,title:"HQ AI media · "+task.role,format:"promo_video",content_type:"promo_video",status:"draft",aspect_ratio:"9:16",duration_sec:plan.durationSec,language:plan.language,metadata:{hqMarketingMedia:rec}});
  if(reservationError){
    const existing=await read();
    return existing&&existing.selection===selection&&existing.role===task.role?describe(existing):fail("Reservation not confirmed; check status before another attempt",409);
  }
  const state=async(value:string)=>{rec.state=value;await db.from("projects").update({metadata:{hqMarketingMedia:rec}}).eq("user_id",owner).eq("id",id);};
  try{
    const headers={"Content-Type":"application/json",Authorization:request.headers.get("authorization")??""};
    const payload=task.kind==="image"?{prompt:task.text,ratio:"9:16",quality:"medium",operation:"generate"}:{text:task.text,language:task.language,voice:"alloy"};
    const req=new Request(request.url,{method:"POST",headers,body:JSON.stringify(payload)});
    const response=task.kind==="image"?await (await import("@/lib/providers/image-request.server")).handleImageRequest(req):await (await import("@/lib/providers/tts-request.server")).handleTtsRequest(req);
    if(!response.ok){await state("failed");return ok({asset:{...rec,requestId:id},message:"Provider or credit guard rejected generation. Check your credit history before another attempt."});}
    let mime:string,bytes:Buffer;
    if(task.kind==="image"){
      const data=await response.json() as {image?:string};
      const match=typeof data.image==="string"&&data.image.length<=MAX_AI_BYTES*1.4?/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data.image):null;
      if(!match)throw new Error("Unexpected image response");
      mime=match[1];bytes=Buffer.from(match[2],"base64");
    }else{
      mime=response.headers.get("content-type")??"";
      // Stream with a hard byte limit, not an unbounded arrayBuffer.
      const reader=response.body?.getReader();if(!reader)throw new Error("Missing audio");
      const chunks:Uint8Array[]=[];let size=0;
      try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>MAX_AI_BYTES){await reader.cancel();throw new Error("Audio too large");}chunks.push(item.value);}}finally{reader.releaseLock();}
      bytes=Buffer.concat(chunks);
    }
    if(!mediaMime(task.role,mime)||bytes.length===0||bytes.length>MAX_AI_BYTES)throw new Error("Invalid media response");
    const path=owner+"/hq-marketing-ai/"+id+"/asset."+MEDIA_MIMES[mime as keyof typeof MEDIA_MIMES];
    const {error}=await db.storage.from(BUCKET).upload(path,bytes,{contentType:mime,upsert:false});
    if(error)throw new Error("Asset upload failed");
    await state("ready");
    return describe(rec);
  }catch{
    await state("needs_reconcile").catch(()=>undefined);
    return ok({asset:{...rec,requestId:id},message:"Generation outcome uncertain; check status and credit history. Do not automatically retry."});
  }
}
