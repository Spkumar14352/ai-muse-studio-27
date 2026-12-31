import { timingSafeEqual } from "node:crypto";
import { marketingAnalytics } from "./marketing-analytics.server.ts";
import { dailyPilotReport } from "../../../hq/src/marketing-live-pilot.ts";
import type { PilotRow } from "../../../hq/src/marketing-operation.ts";
type Env=Record<string,string|undefined>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function reportOwner(authorization:string|null,env:Env=process.env):string|null{
 const owner=env.HQ_MARKETING_REPORT_OWNER_ID??"",secret=env.HQ_MARKETING_REPORT_SECRET??"";
 if(env.VERCEL_ENV!=="production"||env.HQ_MARKETING_REPORT_ENABLED!=="true"||!uuid.test(owner)||secret.length<32||secret.length>256||!authorization?.startsWith("Bearer ")||authorization.length>263)return null;
 const a=Buffer.from(authorization.slice(7)),b=Buffer.from(secret);
 return a.length===b.length&&timingSafeEqual(a,b)?owner:null;
}
// No writes, delivery, provider requests, or credential access. Return aggregates only.
export async function getDailyPilotReport(db:any,owner:string,now=new Date()){
 const {data,error}=await db.rpc("has_role",{_user_id:owner,_role:"admin"});
 if(error||data!==true)return {status:403,body:{ok:false,error:"Forbidden"}};
 const result=await marketingAnalytics(db,owner,{action:"analytics-list",days:180});
 if(result.status!==200)return {status:503,body:{ok:false,error:"Daily report unavailable"}};
 const payload=result.body as {rows?:PilotRow[];truncated?:boolean;pilotVersion?:number};
 if(payload.pilotVersion!==1||!Array.isArray(payload.rows)||typeof payload.truncated!=="boolean")return {status:503,body:{ok:false,error:"Daily report unavailable"}};
 return {status:200,body:{ok:true,report:dailyPilotReport(payload.rows,payload.truncated,now)}};
}
