import { checksComplete, type Review } from "../../../hq/src/marketing-approval.ts";
import { isCurrent, readDryRun } from "../../../hq/src/marketing-schedule.ts";
import { acceptanceOutcome, type AcceptanceReport, type AcceptanceCheck, type CheckStatus } from "../../../hq/src/marketing-acceptance.ts";
import { approvalDigest } from "./marketing-schedule.server.ts";

type Input = {
  jobId:string; review:Review|null; dryRun:unknown;
  validateSource:()=>Promise<unknown>; objectExists:()=>Promise<boolean>;
  destinationsCurrent:(record:NonNullable<ReturnType<typeof readDryRun>>)=>Promise<boolean>;
};
// Does not write DB, sign objects, fetch URLs, verify OAuth or perform publication.
export async function inspectAcceptance(input:Input):Promise<AcceptanceReport>{
  const checks:AcceptanceCheck[]=[];
  const add=(id:string,label:string,status:CheckStatus,detail:string)=>checks.push({id,label,status,detail});
  let source=false;
  try{await input.validateSource();source=true;add("source","Current brief and render binding","pass","Owned source, technical metadata and exact render binding match.");}
  catch{add("source","Current brief and render binding","blocked","Source or technical checks failed; reload the review and correct or regenerate before continuing.");}
  try{const exists=await input.objectExists();add("object","Rendered MP4 storage object",exists?"pass":"blocked",exists?"Expected path, MIME type and byte count match.":"Verified output object unavailable; check storage and regenerate if required.");}
  catch{add("object","Rendered MP4 storage object","unknown","Storage check unavailable; refresh before continuing.");}
  const approved=input.review?.status==="approved"&&checksComplete(input.review.checks);
  add("approval","Saved human approval",approved?"pass":"pending",approved?"The exact saved approval has all required checklist attestations.":"Review the exact reel and save a current approval. No auto-approval.");
  let record:ReturnType<typeof readDryRun>=null;
  let invalid=false;
  try{record=readDryRun(input.dryRun);}catch{invalid=true;}
  const current=!!record&&!!input.review&&isCurrent(record,input.review,approvalDigest(input.review));
  const last=record?.history.at(-1);
  const simulated=current&&record?.status==="simulated"&&record.attempts>0&&last?.action==="simulate"&&last.revision===record.revision&&last.approvalRevision===record.approvalRevision;
  let next="Complete the current approval, then queue and run a manual simulation.";
  if(invalid){add("simulation","Current dry-run evidence","blocked","Protected dry-run record invalid; investigate with an administrator.");next="Inspect the protected record; do not edit it manually.";}
  else if(!record){add("simulation","Current dry-run evidence","pending","No simulation record for this render.");}
  else if(!current){add("simulation","Current dry-run evidence","blocked","Approval changed; the previously queued/simulated record is stale.");next="Review the current source and approval; queue a new revision if eligible.";}
  else if(simulated){add("simulation","Current dry-run evidence","pass","Stored simulation completed against this approval revision; no post was created.");next="Check current provider identity and final offer manually; real publication remains outside HQ dry-run.";}
  else if(record.status==="simulated"){add("simulation","Current dry-run evidence","blocked","Simulation history does not match the stored revision.");next="Inspect the inconsistent protected record; do not publish.";}
  else if(record.status==="cancelled"){add("simulation","Current dry-run evidence","blocked","Simulation cancelled.");next="Review and approve a fresh revision if a new simulation is required.";}
  else if(record.attempts>=5||record.history.length>=50){add("simulation","Current dry-run evidence","blocked","Retry or history limit reached.");next="Investigate the underlying failure and create a fresh render/review; do not blindly retry.";}
  else if(Date.parse(record.dueAt)>Date.now()){add("simulation","Current dry-run evidence","pending","Approved time has not arrived.");next="Wait for the approved simulation time; do not bypass the schedule.";}
  else {add("simulation","Current dry-run evidence",record.status==="blocked"?"blocked":"pending",record.status==="blocked"?"Simulation blocked; inspect its queue history and resolve the cause.":"Queued; manual simulation remains pending.");next="Check the queue history and destination state, then retry only if eligible.";}
  if(!record||!current){add("destinations","Stored destination eligibility","pending","A current queued or simulated record is required.");}
  else try{
    const valid=await input.destinationsCurrent(record);
    add("destinations","Stored destination eligibility",valid?"pass":"blocked",valid?"Exact stored account identities, provider configuration and recorded grants match. No live provider probe was performed.":"One or more accounts changed, expired, or lost recorded eligibility; reconnect and create a new approval revision if needed.");
    if(!valid)next="Resolve the destination account mismatch before another simulation.";
  }catch{add("destinations","Stored destination eligibility","unknown","Account records temporarily unavailable; refresh later.");next="Refresh and investigate account availability before retrying.";}
  if(!source)next="Reload review; correct the source and regenerate if the binding changed.";
  else if(checks.find(c=>c.id==="object")?.status!=="pass")next="Investigate the render object before approval or retry.";
  add("live-provider","Live social account identity","pending","Not probed here. Use the existing read-only Social accounts verification explicitly; it does not prove publishing permission.");
  add("publication","Actual social publication","pending","Not enabled by this acceptance check. Separate release authorization and platform review required.");
  return {version:1,mode:"dry-run-only",jobId:input.jobId,checkedAt:new Date().toISOString(),reviewRevision:input.review?.revision??0,scheduleRevision:record?.revision??0,outcome:acceptanceOutcome(checks),actualPublishingAuthorized:false,checks,nextStep:next};
}
