import { probeAccount, storedStatus, missingScopes } from "./social-account-probe.server.ts";
import { PLATFORM, type DryRun } from "../../../hq/src/marketing-schedule.ts";
import type { Channel } from "../../../hq/src/campaign-intelligence";
type Dest=DryRun["destinations"][number];
type Deps={decrypt:(cipher:string,iv:string)=>Promise<string>;graph:string;fetcher?:typeof fetch};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const blocked=(message:string)=>({status:"reconnect" as const,message,missing:[] as string[]});
const unknown=(message:string)=>({status:"unknown" as const,message,missing:[] as string[]});
// Only exact approved destination. No token returned, no token refresh, no provider write.
export async function verifyPilotDestination(db:any,owner:string,d:Dest,deps?:Deps){
 try{
  const platform=PLATFORM[d.channel as Channel];
  if(!platform)return blocked("Unsupported destination");
  const {data:a,error}=await db.from("platform_connections").select("id,platform,account_id,status,expires_at,scopes,metadata,access_token_encrypted,token_iv").eq("user_id",owner).eq("id",d.connectionId).eq("platform",platform).maybeSingle();
  if(error)return unknown("Connection unavailable");
  if(!a||a.account_id!==d.accountId||storedStatus(a)!=="unverified"||obj(a.metadata).scope_source!=="provider-response"||missingScopes(platform,a.scopes??[]).length||!a.access_token_encrypted||!a.token_iv)return blocked("Reconnect the exact approved account");
  const dependency:Deps=deps??{decrypt:(await import("@/lib/oauth-crypto.server")).decryptSecret,graph:(await import("@/lib/oauth-providers.server")).GRAPH};
  const token=await dependency.decrypt(a.access_token_encrypted,a.token_iv);
  return await probeAccount(platform,d.accountId,token,a.scopes??[],obj(a.metadata).scope_source,dependency.graph,dependency.fetcher??fetch,true);
 }catch{return unknown("Read-only verification unavailable; reconnect or check again later");}
}
