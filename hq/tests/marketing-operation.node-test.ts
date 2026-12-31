import test from "node:test";
import assert from "node:assert/strict";
import {buildTrackingLink,trackingFromDestination,makeMeasurement,readMeasurement,summarizePilot,productPilotReadiness,type PilotRow} from "../src/marketing-operation.ts";
import {template} from "../src/marketing-profile.ts";
const kit="55555555-5555-4555-8555-555555555555",start="2026-12-01",now=new Date("2026-12-15T06:00:00Z");
const tracking=buildTrackingLink("https://example.com/download?ref=hello","ai-blueprint",kit,start);
test("M11 tracking preserves query and enforces exact product, kit and start",()=>{
 assert.match(tracking.destination,/ref=hello/);assert.equal(tracking.end,"2026-12-30");
 assert.deepEqual(trackingFromDestination(tracking.destination,"ai-blueprint",kit),tracking);
 assert.equal(trackingFromDestination(tracking.destination,"prodx-split",kit),null);
 assert.equal(trackingFromDestination(tracking.destination+"&utm_campaign="+tracking.campaign,"ai-blueprint",kit),null);
 assert.throws(()=>buildTrackingLink(tracking.destination,"ai-blueprint",kit,"2027-01-01"));
 assert.throws(()=>buildTrackingLink("https://example.com/?token=secret","ai-blueprint",kit,start));
 assert.throws(()=>buildTrackingLink("http://example.com","ai-blueprint",kit,start));
});
const raw={campaign:tracking.campaign,from:start,to:"2026-12-15",sessions:100,convertedSessions:5,attested:true};
test("M11 observed same-session conversion validation; no inferred sales",()=>{
 const r=makeMeasurement(raw,tracking,"purchase",2,"youtube_shorts:fixture",null,now);assert.equal(r.sessions,100);assert.equal(r.convertedSessions,5);assert.deepEqual(readMeasurement(r),r);
 for(const bad of [{...raw,attested:false},{...raw,convertedSessions:101},{...raw,to:"2026-12-16"},{...raw,sessions:-1},{...raw,from:"2026-11-30"},{...raw,campaign:"another"}])assert.throws(()=>makeMeasurement(bad,tracking,"purchase",2,"post",null,now));
 assert.throws(()=>makeMeasurement(raw,tracking,"awareness",2,"post",null,now));
 assert.equal(makeMeasurement({...raw,convertedSessions:null},tracking,"awareness",2,"post",null,now).convertedSessions,null);
});
const measurement=makeMeasurement(raw,tracking,"purchase",2,"youtube_shorts:fixture",null,now);
const row: PilotRow={id:"job",completedAt:"2026-12-14T20:00:00Z",productKey:"ai-blueprint",approvalStatus:"approved",reviewRevision:2,channels:["youtube_shorts"],dryRunStatus:"simulated",automatic:false,attempts:1,performance:null,invalid:false,tracking,publication:[{channel:"youtube_shorts",state:"submitted",updatedAt:"2026-12-14T20:00:00Z",approvalRevision:2,options:{visibility:"private",madeForKids:false,synthetic:false,shareToFeed:false}}],measurement,measurementCurrent:true};
test("M11 IST review distinguishes submissions from simulations and excludes duplicate reports",()=>{
 let s=summarizePilot([row],"2026-12-15");assert.equal(s.products[0].completedToday,1);assert.equal(s.products[0].submittedToday,1);assert.equal(s.products[0].simulated,1);assert.equal(s.campaigns[0].rate,5);
 s=summarizePilot([row,{...row,id:"duplicate"}],"2026-12-15");assert.equal(s.campaigns[0].measurement,null);assert.equal(s.campaigns[0].ambiguous,true);
 assert.equal(summarizePilot([{...row,measurementCurrent:false}],"2026-12-15").campaigns[0].rate,null);
 assert.equal(summarizePilot([{...row,measurement:{...measurement,sessions:0,convertedSessions:0}}],"2026-12-15").campaigns[0].rate,null);
});
test("M11 product readiness uses real saved briefs, not default launch assumptions",()=>{
 const catalog={businesses:[{id:"b",name:"Business",status:"active"}],products:[],kits:[{id:kit,name:"Incomplete",updated_at:now.toISOString(),profile:{...template("shubhodayam"),businessId:"b"},primary_color:null,secondary_color:null,referenceCount:0}]};
 const s=productPilotReadiness(catalog);assert.equal(s.length,4);assert.ok(s.every(p=>!p.ready));assert.ok(s.find(p=>p.product==="shubhodayam")!.kits[0].issues.length);
});
