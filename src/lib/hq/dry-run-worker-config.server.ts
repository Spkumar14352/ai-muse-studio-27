import { timingSafeEqual } from "node:crypto";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Env=Record<string,string|undefined>;
export function workerConfiguration(env:Env=process.env){
  const owner=env.HQ_DRY_RUN_WORKER_OWNER_ID??"";
  const secret=env.HQ_DRY_RUN_WORKER_SECRET??"";
  const configured=UUID.test(owner)&&secret.length>=32&&secret.length<=1024;
  return {owner:configured?owner:"",configured,enabled:configured&&env.HQ_DRY_RUN_WORKER_ENABLED==="true"};
}
export function workerAvailableFor(owner:string,env:Env=process.env):boolean {
  const config=workerConfiguration(env);
  return config.enabled&&config.owner===owner;
}
export function authorizeWorker(given:string|null,env:Env=process.env):boolean {
  const secret=env.HQ_DRY_RUN_WORKER_SECRET??"";
  if(secret.length<32||secret.length>1024||!given||given.length>1024)return false;
  const expected=Buffer.from(secret),actual=Buffer.from(given);
  return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
