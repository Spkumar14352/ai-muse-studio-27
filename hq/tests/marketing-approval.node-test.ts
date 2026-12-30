import test from "node:test";
import assert from "node:assert/strict";
import { applyReview, checksComplete, EMPTY_CHECKS, parsePacket, type Binding, type Packet, type Review } from "../src/marketing-approval.ts";
import { marketingApproval } from "../../src/lib/hq/marketing-approval.server.ts";
import { template } from "../src/marketing-profile.ts";
import { buildCalendar } from "../src/campaign-intelligence.ts";
import { buildCreative, ROLES } from "../src/creative-orchestration.ts";
import { renderManifest } from "../src/marketing-render.ts";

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
function fixture(){
 const profile={...template("prodx-split"),businessId:"b",release:"preview" as const,goal:"awareness" as const,audience:"Friends",facts:"Verified fixture",cta:"See preview",destination:"https://example.com"};
 const plan=buildCreative({profile,item:buildCalendar(profile,"2026-12-31",["youtube_shorts","instagram_reels"])[7],kitId,revision,duration:30,hookId:"question",fact:profile.facts});
 const manifest=renderManifest(owner,project,plan,ROLES.map(role=>({role,mime:"image/png",size:100})),true);
 const job={id:jobId,user_id:owner,project_id:project,manifest,status:"completed",output_path:binding.outputPath,lease_id:lease,completed_at:revision,created_at:revision,output_metadata:{width:1080,height:1920,fps:30,codec:"h264",duration:30,bytes:1024,quality:{blackIntervals:0}} as Record<string,unknown>};
 const tables:Record<string,Record<string,unknown>[]>={
  professional_render_jobs:[job],projects:[{id:project,user_id:owner,metadata:{hqMarketingRender:{version:1,plan,rightsAttested:true,manifest}}}],brand_kits:[{id:kitId,user_id:owner,updated_at:revision,metadata:{hqMarketingProfile:profile}}]
 };
 let storageExists=true;
 const get=(r:Record<string,unknown>,key:string):unknown=>key==="output_metadata->hq_approval"?((r.output_metadata as Record<string,unknown>)?.hq_approval??null):key==="output_metadata->hq_approval->>revision"?String(((r.output_metadata as Record<string,unknown>)?.hq_approval as Review|undefined)?.revision??""):r[key];
 const db={from(table:string){
   const predicates:Array<(r:Record<string,unknown>)=>boolean>=[];let patch:Record<string,unknown>|null=null;let max=100;
   const exec=()=>{const found=tables[table].filter(r=>predicates.every(p=>p(r))).slice(0,max);if(patch)found.forEach(r=>Object.assign(r,patch));return found;};
   const q={select(){return q;},eq(k:string,v:unknown){predicates.push(r=>get(r,k)===v);return q;},is(k:string,v:unknown){predicates.push(r=>get(r,k)===v);return q;},order(){return q;},limit(n:number){max=n;return q;},update(p:Record<string,unknown>){patch=p;return q;},async maybeSingle(){return {data:exec()[0]??null,error:null};},then(resolve:(v:unknown)=>unknown){return Promise.resolve({data:exec(),error:null}).then(resolve);}};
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
