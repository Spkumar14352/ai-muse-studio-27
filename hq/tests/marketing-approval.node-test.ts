import { buildTrackingLink } from "../src/marketing-operation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { applyReview, checksComplete, EMPTY_CHECKS, parsePacket, type Binding, type Packet, type Review } from "../src/marketing-approval.ts";
import { marketingApproval } from "../../src/lib/hq/marketing-approval.server.ts";
import { template } from "../src/marketing-profile.ts";
import { buildCalendar } from "../src/campaign-intelligence.ts";
import { buildCreative, ROLES } from "../src/creative-orchestration.ts";
import { renderManifest } from "../src/marketing-render.ts";
import { REQUIRED_SCOPES } from "../../src/lib/hq/social-account-probe.server.ts";
import { type DryRun, canAutoRun, retryDelayMs } from "../src/marketing-schedule.ts";
import { runDryRunWorker } from "../../src/lib/hq/dry-run-worker.server.ts";
import { authorizeWorker, workerConfiguration } from "../../src/lib/hq/dry-run-worker-config.server.ts";
import { marketingAnalytics } from "../../src/lib/hq/marketing-analytics.server.ts";
import { canonicalPost, parseCounts, summarizeAnalytics, type AnalyticsRow, type PerformanceRecord } from "../src/marketing-performance.ts";

const owner="11111111-1111-4111-8111-111111111111",project="22222222-2222-4222-8222-222222222222",jobId="33333333-3333-4333-8333-333333333333",lease="44444444-4444-4444-8444-444444444444",kitId="55555555-5555-4555-8555-555555555555";
const now=Date.parse("2026-12-30T10:00:00Z");
const revision="2026-12-30T09:00:00Z";
const binding:Binding={jobId,projectId:project,outputPath:owner+"/"+jobId+"/"+lease+".mp4",leaseId:lease,completedAt:revision,kitId,briefRevision:revision,briefDigest:"fixture",productKey:"prodx-split",destination:"https://example.com",allowedChannels:["youtube_shorts","instagram_reels"]};
const packet:Packet={platforms:[{channel:"youtube_shorts",title:"Fixture title",caption:"Fixture caption",hashtags:["#ProdX","#తెలుగు"]}],scheduledAt:new Date(now+86400000).toISOString()};
const checks={playback:true,accuracy:true,mediaRights:true,captions:true,platform:true};
test("approval packet restricts platform, time, copy and tags",()=>{
 assert.deepEqual(parsePacket(packet,binding.allowedChannels,now),packet);
 assert.throws(()=>parsePacket({...packet,scheduledAt:new Date(now-1).toISOString()},binding.allowedChannels,now));
 assert.throws(()=>parsePacket({...packet,scheduledAt:"2026-12-31 12:00"},binding.allowedChannels,now));
 assert.throws(()=>parsePacket({...packet,platforms:[...packet.platforms,...packet.platforms]},binding.allowedChannels,now));
 assert.throws(()=>parsePacket({...packet,platforms:[{...packet.platforms[0],channel:"facebook_reels"}]},binding.allowedChannels,now));
 assert.throws(()=>parsePacket({...packet,platforms:[{...packet.platforms[0],hashtags:["#a","#A"]}]},binding.allowedChannels,now));
 assert.throws(()=>parsePacket({...packet,platforms:[{...packet.platforms[0],title:"x".repeat(101)}]},binding.allowedChannels,now));
});
test("requires saved revision and all exact checklist keys, preserves saved packet",()=>{
 const r=applyReview(null,binding,"submit",0,{packet},owner,now);
 assert.equal(r.status,"pending_review");assert.equal(r.revision,1);assert.equal(checksComplete(EMPTY_CHECKS),false);
 assert.throws(()=>applyReview(r,binding,"approve",0,{checks},owner,now));
 assert.throws(()=>applyReview(r,binding,"approve",1,{checks:{...checks,captions:false}},owner,now));
 assert.throws(()=>applyReview(r,binding,"approve",1,{checks:{...checks,extra:true}},owner,now));
 const approved=applyReview(r,binding,"approve",1,{checks,packet:{platforms:[]}},owner,now);
 assert.equal(approved.status,"approved");assert.deepEqual(approved.packet,packet);assert.equal(approved.history.length,2);
 assert.throws(()=>applyReview(approved,binding,"submit",2,{packet},owner,now));
 assert.throws(()=>applyReview(r,{...binding,leaseId:"changed"},"approve",1,{checks},owner,now));
});
test("request changes, resubmit, reject, revoke and resubmit preserve audit",()=>{
 let r=applyReview(null,binding,"submit",0,{packet},owner,now);
 assert.throws(()=>applyReview(r,binding,"request_changes",1,{note:""},owner,now));
 r=applyReview(r,binding,"request_changes",1,{note:"Fix CTA"},owner,now);
 r=applyReview(r,binding,"submit",2,{packet},owner,now);
 r=applyReview(r,binding,"reject",3,{note:"Wrong clip"},owner,now);
 r=applyReview(r,binding,"submit",4,{packet},owner,now);
 r=applyReview(r,binding,"approve",5,{checks},owner,now);
 r=applyReview(r,binding,"revoke",6,{note:"Product changed"},owner,now);
 assert.equal(r.status,"revoked");assert.equal(r.history.length,7);
 assert.deepEqual(r.history.map(e=>e.action),["submit","request_changes","submit","reject","submit","approve","revoke"]);
 assert.equal(r.history[5].actor,owner);assert.deepEqual(r.history[5].packet,packet);assert.equal(checksComplete(r.checks),false);
});
test("expired publishing intent cannot receive approval",()=>{
 const r=applyReview(null,binding,"submit",0,{packet},owner,now);
 assert.throws(()=>applyReview(r,binding,"approve",1,{checks},owner,now+86400001));
});

// Service-role repository fixture: emulate owner/output/revision predicates and storage; no network.
function fixture(tagged=false){
 const profile={...template("prodx-split"),businessId:"b",release:"preview" as const,goal:"awareness" as const,audience:"Friends",facts:"Verified fixture",cta:"See preview",destination:"https://example.com"};
 if(tagged)profile.destination=buildTrackingLink(profile.destination,profile.productKey,kitId,"2026-12-01").destination;
 const plan=buildCreative({profile,item:buildCalendar(profile,tagged?"2026-12-01":"2026-12-31",["youtube_shorts","instagram_reels"])[7],kitId,revision,duration:30,hookId:"question",fact:profile.facts});
 const manifest=renderManifest(owner,project,plan,ROLES.map(role=>({role,mime:"image/png",size:100})),true);
 const job={id:jobId,user_id:owner,project_id:project,manifest,status:"completed",output_path:binding.outputPath,lease_id:lease,completed_at:revision,created_at:revision,output_metadata:{width:1080,height:1920,fps:30,codec:"h264",duration:30,bytes:1024,quality:{blackIntervals:0}} as Record<string,unknown>};
 const tables:Record<string,Record<string,unknown>[]>={
  professional_render_jobs:[job],projects:[{id:project,user_id:owner,metadata:{hqMarketingRender:{version:1,plan,rightsAttested:true,manifest}}}],brand_kits:[{id:kitId,user_id:owner,updated_at:revision,metadata:{hqMarketingProfile:profile}}]
 };
 let storageExists=true;
 const get=(r:Record<string,unknown>,key:string):unknown=>{
  const m=key.match(/^output_metadata->(hq_approval|hq_dry_run|hq_performance|hq_publication|hq_campaign_measurement)(?:->>([A-Za-z]+))?$/);if(!m)return r[key];
  const value=(r.output_metadata as Record<string,unknown>)?.[m[1]]??null;
  return m[2]?String((value as Record<string,unknown>|null)?.[m[2]]??""):value;
 };
 const db={async rpc(_name:string,args:{_user_id:string;_role:string}){return {data:args._user_id===owner&&args._role==="admin",error:null};},from(table:string){
   const predicates:Array<(r:Record<string,unknown>)=>boolean>=[];let patch:Record<string,unknown>|null=null;let max=100;
   const exec=()=>{const found=(tables[table]??[]).filter(r=>predicates.every(p=>p(r))).slice(0,max);if(patch)found.forEach(r=>Object.assign(r,patch));return structuredClone(found);};
   const q={select(){return q;},eq(k:string,v:unknown){predicates.push(r=>get(r,k)===v);return q;},is(k:string,v:unknown){predicates.push(r=>get(r,k)===v);return q;},in(k:string,v:unknown[]){predicates.push(r=>v.includes(get(r,k)));return q;},lte(k:string,v:string){predicates.push(r=>String(get(r,k))<=v);return q;},gte(k:string,v:string){predicates.push(r=>String(get(r,k))>=v);return q;},order(){return q;},limit(n:number){max=n;return q;},update(p:Record<string,unknown>){patch=p;return q;},async maybeSingle(){return {data:exec()[0]??null,error:null};},then(resolve:(v:unknown)=>unknown){return Promise.resolve({data:exec(),error:null}).then(resolve);}};
   return q;
  },storage:{from(){return {async list(){return {data:storageExists?[{name:lease+".mp4",metadata:{size:1024,mimetype:"video/mp4"}}]:[],error:null};},async createSignedUrl(){return {data:{signedUrl:"https://example.com/fixture.mp4"}};}};}}};
 const catalog={businesses:[{id:"b",name:"Fixture",status:"active"}],products:[]};
 return {job,tables,catalog,db,removeStorage:()=>{storageExists=false;},call:(body:Record<string,unknown>,actor=owner)=>marketingApproval(db,actor,body,catalog)};
}
test("server review flow checks exact output, owner, job source and CAS",async()=>{
 const f=fixture();
 assert.equal((await f.call({action:"approval-detail",jobId},project)).status,404);
 const d=await f.call({action:"approval-detail",jobId});
 assert.equal(d.status,200);assert.equal(d.body.blocker,"");
 const p={...packet,scheduledAt:null};
 const results=await Promise.all([f.call({action:"approval-submit",jobId,expectedRevision:0,packet:p}),f.call({action:"approval-submit",jobId,expectedRevision:0,packet:p})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.call({action:"approval-approve",jobId,expectedRevision:0,checks})).status,409);
 assert.equal((await f.call({action:"approval-approve",jobId,expectedRevision:1,checks})).status,200);
 assert.equal(f.job.output_metadata.width,1080);assert.equal((f.job.output_metadata.hq_approval as Review).status,"approved");
 f.tables.brand_kits[0].updated_at="changed";
 assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Stale source"})).status,200);
 assert.equal((await f.call({action:"approval-submit",jobId,expectedRevision:3,packet:p})).status,409);
});
test("server refuses missing output and modified source plan",async()=>{
 const f=fixture();
 f.removeStorage();assert.equal((await f.call({action:"approval-submit",jobId,expectedRevision:0,packet:{...packet,scheduledAt:null}})).status,409);
 const g=fixture();const metadata=g.tables.projects[0].metadata as {hqMarketingRender:{plan:{caption:string}}};metadata.hqMarketingRender.plan.caption="Modified";
 assert.equal((await g.call({action:"approval-submit",jobId,expectedRevision:0,packet:{...packet,scheduledAt:null}})).status,409);
});

const destinationId="66666666-6666-4666-8666-666666666666";
const otherDestination="77777777-7777-4777-8777-777777777777";
const setupSchedule=(f:ReturnType<typeof fixture>)=>{
 f.tables.platform_connections=[
  {id:destinationId,user_id:owner,platform:"youtube",account_id:"fixture-channel",account_label:"Fixture YouTube",status:"connected",expires_at:null,scopes:REQUIRED_SCOPES.youtube,metadata:{scope_source:"provider-response"}},
  {id:otherDestination,user_id:project,platform:"youtube",account_id:"other-channel",status:"connected",expires_at:null,scopes:REQUIRED_SCOPES.youtube,metadata:{scope_source:"provider-response"}},
 ];
 f.tables.oauth_provider_configs=[{provider:"google",enabled:true,client_id:"fixture-client",client_secret_encrypted:"fixture-cipher",client_secret_iv:"fixture-iv"}];
};
const approveFixture=async(f:ReturnType<typeof fixture>,scheduledAt:string|null=null)=>{
 assert.equal((await f.call({action:"approval-submit",jobId,expectedRevision:0,packet:{...packet,scheduledAt}})).status,200);
 assert.equal((await f.call({action:"approval-approve",jobId,expectedRevision:1,checks})).status,200);
};
const queueRequest={action:"schedule-create",jobId,expectedReviewRevision:2,expectedScheduleRevision:0,destinations:{youtube_shorts:destinationId}};
const runRequest={action:"schedule-run",jobId,expectedReviewRevision:2,expectedScheduleRevision:1};
const withTestKey=async(fn:()=>Promise<void>)=>{
 const saved=process.env.OAUTH_TOKEN_ENCRYPTION_KEY;process.env.OAUTH_TOKEN_ENCRYPTION_KEY="fixture-test-key-not-real-0000000000";
 try{await fn();}finally{if(saved===undefined)delete process.env.OAUTH_TOKEN_ENCRYPTION_KEY;else process.env.OAUTH_TOKEN_ENCRYPTION_KEY=saved;}
};
test("M5C dry-run requires approval, owner-matched account and exact approved platforms; list exposes no credential",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);
 assert.equal((await f.call(queueRequest)).status,409);
 await approveFixture(f);
 const opts=await f.call({action:"schedule-options"});
 assert.equal((opts.body.accounts as unknown[]).length,1);
 assert.ok(!JSON.stringify(opts).includes("fixture-cipher"));
 assert.equal((await f.call({...queueRequest,destinations:{youtube_shorts:otherDestination}})).status,409);
 assert.equal((await f.call({...queueRequest,destinations:{facebook_reels:destinationId}})).status,409);
 assert.equal((await f.call(queueRequest,project)).status,404);
 assert.equal((await f.call(queueRequest)).status,200);
 const list=await f.call({action:"schedule-list"});
 assert.equal((list.body.items as unknown[]).length,1);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).mode,"dry-run");
 assert.deepEqual((f.job.output_metadata.hq_approval as Review).packet,{...packet,scheduledAt:null});
}));
test("M5C duplicate requests and concurrent runs cannot produce multiple simulation successes",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);
 const queued=await Promise.all([f.call(queueRequest),f.call(queueRequest)]);
 assert.deepEqual(queued.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.call({...queueRequest,expectedScheduleRevision:1})).status,409);
 const ran=await Promise.all([f.call(runRequest),f.call(runRequest)]);
 assert.deepEqual(ran.map(r=>r.status).sort(),[200,409]);
 const record=f.job.output_metadata.hq_dry_run as DryRun;
 assert.equal(record.status,"simulated");assert.equal(record.attempts,1);
 assert.equal((await f.call({...runRequest,expectedScheduleRevision:2})).status,409);
 assert.equal(f.job.output_metadata.width,1080);
}));
test("M5C future schedule cannot run early, and cancel is final",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);const due=new Date(Date.now()+3600000).toISOString();await approveFixture(f,due);
 assert.equal((await f.call(queueRequest)).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).dueAt,due);
 assert.equal((await f.call(runRequest)).status,409);
 assert.equal((await f.call({...runRequest,action:"schedule-cancel"})).status,200);
 assert.equal((await f.call({...runRequest,expectedScheduleRevision:2})).status,409);
}));
test("M5C revoked approval invalidates dry-run; concurrent writes preserve both journals",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);
 assert.equal((await f.call(queueRequest)).status,200);
 const results=await Promise.all([f.call(runRequest),f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Release changed"})]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 // If simulation won the race, the revocation is allowed after reloading.
 if((f.job.output_metadata.hq_approval as Review).status==="approved")assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Release changed"})).status,200);
 const record=f.job.output_metadata.hq_dry_run as DryRun;
 assert.equal((await f.call({...runRequest,expectedReviewRevision:3,expectedScheduleRevision:record.revision})).status,409);
 const listed=(await f.call({action:"schedule-list"})).body.items as {stale:boolean}[];
 assert.equal(listed[0].stale,true);
}));
test("M5C changed account ID blocks run; explicit retry succeeds only after restoring exact account",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);assert.equal((await f.call(queueRequest)).status,200);
 f.tables.platform_connections[0].account_id="changed-channel";
 assert.equal((await f.call(runRequest)).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).status,"blocked");
 f.tables.platform_connections[0].account_id="fixture-channel";
 assert.equal((await f.call({...runRequest,expectedScheduleRevision:2})).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).status,"simulated");
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).attempts,2);
}));
test("M5C missing exact media, stale source, or missing recorded grants blocks simulation",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);assert.equal((await f.call(queueRequest)).status,200);
 f.removeStorage();
 assert.equal((await f.call(runRequest)).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).status,"blocked");
 const g=fixture();setupSchedule(g);await approveFixture(g);
 g.tables.platform_connections[0].scopes=[];
 assert.equal((await g.call(queueRequest)).status,409);
 g.tables.platform_connections[0].scopes=REQUIRED_SCOPES.youtube;
 assert.equal((await g.call(queueRequest)).status,200);
 g.tables.brand_kits[0].updated_at="changed";
 assert.equal((await g.call(runRequest)).status,200);
 assert.equal((g.job.output_metadata.hq_dry_run as DryRun).status,"blocked");
}));

const workerEnv={HQ_DRY_RUN_WORKER_OWNER_ID:owner,HQ_DRY_RUN_WORKER_ENABLED:"true",HQ_DRY_RUN_WORKER_SECRET:"fixture-background-secret-not-real-00000000"};
const withWorker=async(fn:()=>Promise<void>)=>withTestKey(async()=>{
 const saved=Object.fromEntries(Object.keys(workerEnv).map(k=>[k,process.env[k]]));
 Object.assign(process.env,workerEnv);
 try{await fn();}finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
const autoEnable={action:"schedule-auto-enable",jobId,expectedReviewRevision:2,expectedScheduleRevision:1};
const readyWorkerFixture=async(scheduledAt:string|null=null)=>{
 const f=fixture();setupSchedule(f);f.tables.hq_businesses=f.catalog.businesses;f.tables.pxs_products=[];f.tables.hq_product_business=[];
 await approveFixture(f,scheduledAt);assert.equal((await f.call(queueRequest)).status,200);return f;
};
test("M5D dedicated worker requires strong separate secret, owner and explicit enabled flag",()=>{
 assert.equal(workerConfiguration({}).enabled,false);
 assert.equal(workerConfiguration({...workerEnv,HQ_DRY_RUN_WORKER_ENABLED:"false"}).enabled,false);
 assert.equal(authorizeWorker("wrong",workerEnv),false);
 assert.equal(authorizeWorker(workerEnv.HQ_DRY_RUN_WORKER_SECRET,workerEnv),true);
 assert.equal(authorizeWorker(workerEnv.HQ_DRY_RUN_WORKER_SECRET,{...workerEnv,HQ_DRY_RUN_WORKER_SECRET:"short"}),false);
 assert.equal(workerConfiguration({...workerEnv,HQ_DRY_RUN_WORKER_OWNER_ID:"invalid"}).configured,false);
});
test("M5D worker processes only due opt-in records, preserves approval, concurrent tick cannot duplicate",()=>withWorker(async()=>{
 const f=await readyWorkerFixture();
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
 assert.equal((await f.call(autoEnable)).status,200);
 const [a,b]=await Promise.all([runDryRunWorker(f.db,owner),runDryRunWorker(f.db,owner)]);
 assert.equal(a.simulated+b.simulated,1);
 const r=f.job.output_metadata.hq_dry_run as DryRun;
 assert.equal(r.status,"simulated");assert.equal(r.attempts,1);assert.equal(r.automatic,false);
 assert.equal(r.history.at(-1)?.actor,"automatic-dry-run");
 assert.equal((f.job.output_metadata.hq_approval as Review).status,"approved");
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
}));
test("M5D future record, wrong owner, global kill switch and per-job pause prevent execution",()=>withWorker(async()=>{
 const f=await readyWorkerFixture(new Date(Date.now()+3600000).toISOString());
 assert.equal((await f.call(autoEnable)).status,200);
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
 assert.equal((await runDryRunWorker(f.db,project)).scanned,0);
 process.env.HQ_DRY_RUN_WORKER_ENABLED="false";
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
 assert.equal((await f.call({...autoEnable,action:"schedule-auto-disable",expectedScheduleRevision:2})).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).automatic,false);
 process.env.HQ_DRY_RUN_WORKER_ENABLED="true";
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
}));
test("M5D revoked approval pauses automatic record without simulation",()=>withWorker(async()=>{
 const f=await readyWorkerFixture();assert.equal((await f.call(autoEnable)).status,200);
 assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Revoked fixture"})).status,200);
 const result=await runDryRunWorker(f.db,owner);
 assert.equal(result.paused,1);assert.equal(result.simulated,0);
 const r=f.job.output_metadata.hq_dry_run as DryRun;assert.equal(r.automatic,false);assert.equal(r.attempts,0);
}));
test("M5D blocked destinations back off exponentially and stop after five attempts",()=>withWorker(async()=>{
 const f=await readyWorkerFixture();assert.equal((await f.call(autoEnable)).status,200);
 f.tables.platform_connections[0].account_id="bad-account";
 for(let attempt=1;attempt<=5;attempt++){
  const summary=await runDryRunWorker(f.db,owner);assert.equal(summary.blocked,1);
  const r=f.job.output_metadata.hq_dry_run as DryRun;assert.equal(r.attempts,attempt);
  if(attempt<5){
   assert.equal(r.automatic,true);assert.ok(Date.parse(r.nextAttemptAt!)>=Date.now()+retryDelayMs(attempt)-1000);
   assert.equal(canAutoRun(r,Date.now()),false);assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
   // Move only the fixture clock marker; no wall-clock wait or real API.
   r.nextAttemptAt=new Date(Date.now()-1).toISOString();
  }else{assert.equal(r.automatic,false);assert.equal(r.nextAttemptAt,null);}
 }
 assert.equal((await runDryRunWorker(f.db,owner)).scanned,0);
}));
test("M5D worker refuses configured owner without current admin role",()=>withWorker(async()=>{
 const f=await readyWorkerFixture();assert.equal((await f.call(autoEnable)).status,200);
 f.db.rpc=async()=>({data:false,error:null});await assert.rejects(()=>runDryRunWorker(f.db,owner),/not an administrator/);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).attempts,0);
}));

const metrics={views:100,likes:10,comments:2,shares:3,clicks:null};
const manual={channel:"youtube_shorts",url:"https://youtu.be/ABCDEFGHIJK?utm_source=test",observedAt:null,counts:metrics,attested:true};
const analyticsRequest={action:"analytics-record",jobId,expectedReviewRevision:2,expectedPerformanceRevision:0,snapshot:manual};
test("M6 canonical official post URLs, unknown values and invalid counts",()=>{
 assert.equal(canonicalPost("youtube_shorts",manual.url).postKey,canonicalPost("youtube_shorts","https://www.youtube.com/shorts/ABCDEFGHIJK").postKey);
 assert.throws(()=>canonicalPost("youtube_shorts","https://youtube.com.evil.example/shorts/ABCDEFGHIJK"));
 assert.throws(()=>canonicalPost("instagram_reels","https://www.youtube.com/shorts/ABCDEFGHIJK"));
 assert.deepEqual(parseCounts(metrics),metrics);
 assert.throws(()=>parseCounts({...metrics,views:-1}));
 assert.throws(()=>parseCounts({...metrics,likes:1.2}));
 assert.throws(()=>parseCounts({views:null,likes:null,comments:null,shares:null,clicks:null}));
});
test("M6 report requires owned approved reel, attestation and supported channel",async()=>{
 const f=fixture();
 const call=(body:Record<string,unknown>,actor=owner)=>marketingAnalytics(f.db,actor,body);
 assert.equal((await call({...analyticsRequest,expectedReviewRevision:0})).status,409);
 await approveFixture(f);
 assert.equal((await call(analyticsRequest,project)).status,404);
 assert.equal((await call({...analyticsRequest,snapshot:{...manual,attested:false}})).status,409);
 assert.equal((await call({...analyticsRequest,snapshot:{...manual,channel:"facebook_reels",url:"https://www.facebook.com/reel/123456"}})).status,409);
 assert.equal((await call({...analyticsRequest,snapshot:{...manual,observedAt:new Date(Date.now()+3600000).toISOString()}})).status,409);
 const res=await call(analyticsRequest);assert.equal(res.status,200);
 const record=f.job.output_metadata.hq_performance as PerformanceRecord;
 assert.equal(record.entries[0].source,"manual");assert.equal(record.entries[0].counts.clicks,null);assert.equal(record.entries[0].approvalRevision,2);
 assert.equal((await call({...analyticsRequest,expectedPerformanceRevision:1,snapshot:{...manual,url:"https://youtu.be/ZYXWVUTSRQP"}})).status,409);
 assert.equal((await call({action:"analytics-remove",jobId,expectedReviewRevision:2,expectedPerformanceRevision:1,channel:"youtube_shorts"})).status,200);
 assert.equal((f.job.output_metadata.hq_performance as PerformanceRecord).entries.length,0);
});
test("M6 concurrent metric writes and approval changes preserve journals",async()=>{
 const f=fixture();await approveFixture(f);
 const call=(body:Record<string,unknown>)=>marketingAnalytics(f.db,owner,body);
 const results=await Promise.all([call(analyticsRequest),call(analyticsRequest)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const race=await Promise.all([call({...analyticsRequest,expectedPerformanceRevision:1}),f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Changed"})]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 assert.equal(f.job.output_metadata.width,1080);
 assert.ok(f.job.output_metadata.hq_approval);assert.ok(f.job.output_metadata.hq_performance);
});
test("M6 concurrent dry-run execution and metrics preserve both protected records",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);assert.equal((await f.call(queueRequest)).status,200);
 const results=await Promise.all([marketingAnalytics(f.db,owner,analyticsRequest),f.call(runRequest)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 if(!f.job.output_metadata.hq_performance)assert.equal((await marketingAnalytics(f.db,owner,analyticsRequest)).status,200);
 if((f.job.output_metadata.hq_dry_run as DryRun).status!=="simulated")assert.equal((await f.call(runRequest)).status,200);
 assert.equal((f.job.output_metadata.hq_dry_run as DryRun).status,"simulated");assert.ok(f.job.output_metadata.hq_performance);
}));
test("M6 analytics isolates simulation from reported metrics, deduplicates entire cohort",async()=>{
 const f=fixture();await approveFixture(f);
 f.job.completed_at=new Date(Date.now()-86400000).toISOString();
 // Fixture approval binding matches changed completion time for window testing.
 (f.job.output_metadata.hq_approval as Review).binding.completedAt=f.job.completed_at;
 const result=await marketingAnalytics(f.db,owner,{action:"analytics-list",days:90});
 assert.equal(result.status,200);const rows=(result.body as {rows:AnalyticsRow[]}).rows;assert.equal(rows.length,1);
 const empty=summarizeAnalytics(rows);assert.equal(empty.platform[0].counts.views.value,null);assert.equal(empty.operational.approved,1);
 assert.equal((await marketingAnalytics(f.db,project,{action:"analytics-list",days:90})).status,200);
 assert.equal((await marketingAnalytics(f.db,owner,{action:"analytics-list",days:999})).status,400);
 assert.equal((await marketingAnalytics(f.db,owner,analyticsRequest)).status,200);
 const current=(await marketingAnalytics(f.db,owner,{action:"analytics-list",days:90})).body as {rows:AnalyticsRow[]};
 const summary=summarizeAnalytics(current.rows);
 assert.equal(summary.platform[0].counts.views.value,100);assert.equal(summary.platform[0].counts.clicks.value,null);assert.equal(summary.platform[0].interactionsPerView,15);
 const duplicate={...current.rows[0],id:"duplicate"};
 const deduped=summarizeAnalytics(current.rows,[...current.rows,duplicate]);assert.equal(deduped.platform[0].counts.views.value,null);assert.equal(deduped.duplicatePostKeys,1);
});

test("M7 offline pilot approves, simulates once, reports no external metrics and never uses fetch",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);
 const savedFetch=globalThis.fetch;let networkCalls=0;
 globalThis.fetch=async()=>{networkCalls++;throw new Error("Network disabled in pilot");};
 try {
  assert.equal((await f.call(queueRequest)).status,409);
  await approveFixture(f);
  assert.equal((await f.call(queueRequest)).status,200);
  assert.equal((await f.call(runRequest)).status,200);
  assert.equal((await f.call(runRequest)).status,409);
  const rec=f.job.output_metadata.hq_dry_run as DryRun;
  assert.equal(rec.mode,"dry-run");assert.equal(rec.status,"simulated");assert.equal(rec.attempts,1);
  assert.equal(f.job.output_metadata.hq_performance,undefined);
  assert.equal(f.tables.scheduled_posts,undefined);
  assert.equal((await marketingAnalytics(f.db,owner,{action:"analytics-list",days:90})).status,200);
  assert.equal(networkCalls,0);
 } finally {globalThis.fetch=savedFetch;}
}));

import type { AcceptanceReport } from "../src/marketing-acceptance.ts";
const acceptanceRequest={action:"approval-acceptance",jobId};
async function acceptance(f:ReturnType<typeof fixture>):Promise<AcceptanceReport>{
 const res=await f.call(acceptanceRequest);assert.equal(res.status,200);
 return res.body.report as AcceptanceReport;
}
const checkStatus=(r:AcceptanceReport,id:string)=>r.checks.find(c=>c.id===id)?.status;
test("M9 owner-only read-only diagnostic: no approval, no simulation, no real authorization",async()=>{
 const f=fixture();
 assert.equal((await f.call(acceptanceRequest,project)).status,404);
 const before=structuredClone(f.tables);
 const r=await acceptance(f);
 assert.equal(r.outcome,"action-required");assert.equal(r.actualPublishingAuthorized,false);
 assert.equal(checkStatus(r,"source"),"pass");assert.equal(checkStatus(r,"object"),"pass");
 assert.equal(checkStatus(r,"approval"),"pending");assert.equal(checkStatus(r,"simulation"),"pending");
 assert.deepEqual(f.tables,before);
});
test("M9 complete current simulation is verified without fetching or writing credentials",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);
 assert.equal((await f.call(queueRequest)).status,200);
 assert.equal(checkStatus(await acceptance(f),"simulation"),"pending");
 assert.equal((await f.call(runRequest)).status,200);
 const before=structuredClone(f.tables);
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error("network blocked");};
 try{
  const r=await acceptance(f);assert.equal(r.outcome,"simulation-verified");
  assert.equal(r.actualPublishingAuthorized,false);assert.equal(r.reviewRevision,2);assert.equal(r.scheduleRevision,2);
  assert.equal(checkStatus(r,"live-provider"),"pending");assert.equal(checkStatus(r,"publication"),"pending");
  const json=JSON.stringify(r);for(const secret of ["fixture-cipher","fixture-channel","fixture-client","example.com/fixture.mp4",destinationId])assert.ok(!json.includes(secret));
  assert.equal(calls,0);assert.deepEqual(f.tables,before);
 }finally{globalThis.fetch=original;}
}));
test("M9 current approval alone or revoked approval cannot validate simulation",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);assert.equal((await acceptance(f)).outcome,"action-required");
 assert.equal((await f.call(queueRequest)).status,200);assert.equal((await f.call(runRequest)).status,200);
 assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Manual revocation"})).status,200);
 const r=await acceptance(f);assert.equal(r.outcome,"action-required");assert.equal(checkStatus(r,"simulation"),"blocked");
}));
test("M9 stale brief, missing storage and changed stored account invalidate previous success",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);await f.call(queueRequest);await f.call(runRequest);
 f.tables.platform_connections[0].account_id="changed";
 let r=await acceptance(f);assert.equal(r.outcome,"action-required");assert.equal(checkStatus(r,"destinations"),"blocked");
 f.tables.platform_connections[0].account_id="fixture-channel";f.removeStorage();
 r=await acceptance(f);assert.equal(r.outcome,"action-required");assert.equal(checkStatus(r,"object"),"blocked");
 f.tables.brand_kits[0].updated_at="changed";
 r=await acceptance(f);assert.equal(checkStatus(r,"source"),"blocked");assert.equal(r.outcome,"action-required");
}));
test("M9 mismatched history, exhausted attempts and future time are not success",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);await f.call(queueRequest);await f.call(runRequest);
 const record=f.job.output_metadata.hq_dry_run as DryRun;
 record.history[record.history.length-1].action="block";
 assert.equal(checkStatus(await acceptance(f),"simulation"),"blocked");
 record.status="blocked";record.attempts=5;
 assert.match((await acceptance(f)).nextStep,/fresh render/);
 record.attempts=1;record.dueAt=new Date(Date.now()+3600000).toISOString();
 assert.equal(checkStatus(await acceptance(f),"simulation"),"pending");
}));

test("M10 default-off publication status is read-only; direct start and worker fail closed",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);await f.call(queueRequest);await f.call(runRequest);
 const saved=process.env.HQ_MARKETING_LIVE_PUBLISH_ENABLED;delete process.env.HQ_MARKETING_LIVE_PUBLISH_ENABLED;
 const before=structuredClone(f.tables);const fetchBefore=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error("network disabled");};
 try{
  const status=await f.call({action:"approval-publish-status",jobId});assert.equal(status.status,200);assert.deepEqual(status.body.enabled,[]);assert.equal(status.body.publication,null);
  assert.equal((await f.call({action:"approval-publish-start",jobId,channel:"youtube_shorts",confirm:true})).status,503);
  assert.equal(calls,0);assert.deepEqual(f.tables,before);
 }finally{globalThis.fetch=fetchBefore;if(saved!==undefined)process.env.HQ_MARKETING_LIVE_PUBLISH_ENABLED=saved;}
}));
test("M10 in-flight claim blocks approval overwrite; prior attempt remains after review changes",()=>withTestKey(async()=>{
 const f=fixture();setupSchedule(f);await approveFixture(f);await f.call(queueRequest);await f.call(runRequest);
 const entry={channel:"youtube_shorts",connectionId:destinationId,accountId:"fixture-channel",approvalRevision:2,scheduleRevision:2,options:{visibility:"private",madeForKids:false,synthetic:false,shareToFeed:false},state:"in_flight",startedAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
 f.job.output_metadata.hq_publication={version:1,revision:1,entries:[entry]};
 assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Revoke"})).status,409);
 f.job.output_metadata.hq_publication={version:1,revision:2,entries:[{...entry,state:"uncertain"}]};
 assert.equal((await f.call({action:"approval-revoke",jobId,expectedRevision:2,note:"Revoke"})).status,200);
 assert.equal((f.job.output_metadata.hq_publication as {revision:number}).revision,2);
}));

test("M11 records only owner-approved tracked campaign with reported post; CAS and removal",async()=>{
 const f=fixture(true);await approveFixture(f);
 const tracking=buildTrackingLink("https://example.com","prodx-split",kitId,"2026-12-01");
 const req={action:"approval-campaign-record",jobId,expectedReviewRevision:2,expectedMeasurementRevision:0,postKey:"youtube_shorts:AbCdEf12345",measurement:{campaign:tracking.campaign,from:"2026-12-01",to:"2026-12-30",sessions:20,convertedSessions:null,attested:true}};
 const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{throw new Error("Network must not be called");};
 try{
  assert.equal((await f.call(req,project)).status,404);assert.equal((await f.call(req)).status,409);
  const reported=await marketingAnalytics(f.db,owner,analyticsRequest);assert.equal(reported.status,200);
  const snapshot=(f.job.output_metadata.hq_performance as PerformanceRecord).entries[0];
  const request={...req,postKey:snapshot.postKey};
  const results=await Promise.all([f.call(request),f.call(request)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const r=await marketingAnalytics(f.db,owner,{action:"analytics-list",days:180});
  const rows=r.body.rows as import("../src/marketing-operation.ts").PilotRow[];assert.equal(rows[0].measurementCurrent,true);assert.equal(rows[0].measurement?.sessions,20);
  assert.equal((await f.call({action:"approval-campaign-remove",jobId,expectedReviewRevision:2,expectedMeasurementRevision:1,confirm:true})).status,200);
  assert.equal((f.job.output_metadata.hq_campaign_measurement as {removed:boolean}).removed,true);
 }finally{globalThis.fetch=originalFetch;}
});

test("M11 rejects untagged approvals, missing evidence, duplicate anchors and changed source",async()=>{
 const plain=fixture();await approveFixture(plain);
 const f=fixture(true);await approveFixture(f);
 const tracking=buildTrackingLink("https://example.com","prodx-split",kitId,"2026-12-01");
 const req={action:"approval-campaign-record",jobId,expectedReviewRevision:2,expectedMeasurementRevision:0,postKey:"youtube_shorts:ABCDEFGHIJK",measurement:{campaign:tracking.campaign,from:"2026-12-01",to:"2026-12-30",sessions:20,convertedSessions:null,attested:true}};
 assert.equal((await plain.call(req)).status,409);
 assert.equal((await f.call(req)).status,409);
 assert.equal((await marketingAnalytics(f.db,owner,analyticsRequest)).status,200);
 assert.equal((await f.call(req)).status,200);
 const copy=structuredClone(f.job);copy.id=destinationId;f.tables.professional_render_jobs.push(copy);
 assert.equal((await f.call({...req,expectedMeasurementRevision:1})).status,409);
 f.tables.professional_render_jobs.pop();
 f.tables.brand_kits[0].updated_at="changed";
 assert.equal((await f.call({...req,expectedMeasurementRevision:1})).status,409);
});

test("M12 live preflight requires explicit current successful simulation, stays read only",()=>withTestKey(async()=>{
 const f=fixture(true);setupSchedule(f);await approveFixture(f);
 const req={action:"approval-live-pilot",jobId,channel:"youtube_shorts",expectedReviewRevision:2,expectedScheduleRevision:2,confirmReadOnly:true};
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw new Error("Network disabled");};
 try{
  assert.equal((await f.call(req,project)).status,404);assert.equal((await f.call(req)).status,409);
  await f.call(queueRequest);await f.call(runRequest);
  const before=structuredClone(f.tables);
  assert.equal((await f.call({...req,confirmReadOnly:false})).status,403);
  assert.equal((await f.call({...req,channel:"facebook_reels"})).status,409);
  assert.equal((await f.call({...req,expectedScheduleRevision:1})).status,409);
  const r=await f.call(req);assert.equal(r.status,200);
  const report=r.body.liveReport as import("../src/marketing-live-pilot.ts").LivePilotReport;
  assert.equal(report.identityStatus,"reconnect");assert.equal(report.actualPublishingAuthorized,false);assert.equal(report.attributionVerified,false);assert.equal(report.tracking,"tagged");assert.equal(calls,0);assert.deepEqual(f.tables,before);
 }finally{globalThis.fetch=original;}
}));
test("M12 aggregate daily report rechecks role, omits account, render and campaign identities",async()=>{
 const {getDailyPilotReport}=await import("../../src/lib/hq/daily-pilot-report.server.ts");
 const f=fixture(true);await approveFixture(f);
 const r=await getDailyPilotReport(f.db,owner,new Date("2026-12-31T12:00:00Z"));
 assert.equal(r.status,200);assert.equal((await getDailyPilotReport(f.db,project)).status,403);
 const serialized=JSON.stringify(r);for(const value of [owner,jobId,kitId,"example.com",project])assert.ok(!serialized.includes(value));
});
