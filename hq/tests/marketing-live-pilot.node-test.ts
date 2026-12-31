import test from "node:test";
import assert from "node:assert/strict";
import {yesterdayIST,dailyPilotReport} from "../src/marketing-live-pilot.ts";
import {reportOwner,getDailyPilotReport} from "../../src/lib/hq/daily-pilot-report.server.ts";
import {verifyPilotDestination} from "../../src/lib/hq/live-pilot.server.ts";
import {REQUIRED_SCOPES} from "../../src/lib/hq/social-account-probe.server.ts";
const owner="11111111-1111-4111-8111-111111111111",connectionId="66666666-6666-4666-8666-666666666666",secret="fixture-report-secret".repeat(2);
test("M12 report machine auth is production only, opt-in and exact bearer",()=>{
 const env={VERCEL_ENV:"production",HQ_MARKETING_REPORT_ENABLED:"true",HQ_MARKETING_REPORT_OWNER_ID:owner,HQ_MARKETING_REPORT_SECRET:secret};
 assert.equal(reportOwner("Bearer "+secret,env),owner);
 for(const input of [null,secret,"Bearer wrong","Bearer "+secret+"x"])assert.equal(reportOwner(input,env),null);
 assert.equal(reportOwner("Bearer "+secret,{...env,VERCEL_ENV:"preview"}),null);
 assert.equal(reportOwner("Bearer "+secret,{...env,HQ_MARKETING_REPORT_ENABLED:"false"}),null);
 assert.equal(reportOwner("Bearer "+secret,{...env,HQ_MARKETING_REPORT_OWNER_ID:"invalid"}),null);
});
test("M12 previous completed IST day handles midnight; no inferred sales or sensitive data",()=>{
 const now=new Date("2026-12-31T18:30:00Z");assert.equal(yesterdayIST(now),"2026-12-31");
 assert.equal(yesterdayIST(new Date("2026-12-31T18:29:59Z")),"2026-12-30");
 const report=dailyPilotReport([],true,now);assert.equal(report.date,"2026-12-31");assert.equal(report.actualPublishingAuthorized,false);assert.match(report.text,/truncated/);assert.match(report.text,/No sales/);assert.equal(report.products.length,4);
});
test("M12 daily report denies non-admin before querying protected jobs",async()=>{
 const db={rpc:async()=>({data:false,error:null}),from(){throw new Error("No query permitted");}};
 assert.equal((await getDailyPilotReport(db,owner)).status,403);
});
const dest={channel:"youtube_shorts" as const,connectionId,accountId:"fixture-channel",label:"Fixture"};
function connection(accountId="fixture-channel",rowOwner=owner){
 const row={id:connectionId,platform:"youtube",user_id:rowOwner,account_id:accountId,status:"connected",expires_at:null,scopes:REQUIRED_SCOPES.youtube,metadata:{scope_source:"provider-response"},access_token_encrypted:"fixture-encrypted",token_iv:"fixture-iv"};
 return {from(table:string){
  assert.equal(table,"platform_connections");
  const filters:Record<string,string>={};const q={select(){return q;},eq(k:string,v:string){filters[k]=v;return q;},async maybeSingle(){return {data:Object.entries(filters).every(([k,v])=>(row as Record<string,unknown>)[k]===v)?row:null,error:null};}};return q;
 }};
}
test("M12 exact approved destination is owner-scoped and credentials never returned",async()=>{
 let calls=0;const deps={graph:"https://graph.facebook.com/v23.0",decrypt:async()=>secret,fetcher:async(url:any,init?:RequestInit)=>{calls++;assert.match(String(url),/^https:\/\/www.googleapis.com\/youtube\/v3\/channels/);assert.equal(init?.method,"GET");assert.equal(init?.redirect,"error");return Response.json({items:[{id:dest.accountId}]});}};
 const a=await verifyPilotDestination(connection(),owner,dest,deps);assert.equal(a.status,"identity-verified");assert.equal(calls,1);assert.ok(!JSON.stringify(a).includes(secret));
 for(const db of [connection("different"),connection(dest.accountId,"other-owner")])assert.equal((await verifyPilotDestination(db,owner,dest,deps)).status,"reconnect");
 assert.equal(calls,1);
});
test("M12 strict YouTube verification rejects ambiguous channel or pagination",async()=>{
 for(const result of [{items:[{id:dest.accountId},{id:"different"}]},{items:[{id:dest.accountId}],nextPageToken:"more"}]){
  const r=await verifyPilotDestination(connection(),owner,dest,{graph:"https://graph.facebook.com/v23.0",decrypt:async()=>secret,fetcher:async()=>Response.json(result)});
  assert.equal(r.status,"unknown");
 }
});
