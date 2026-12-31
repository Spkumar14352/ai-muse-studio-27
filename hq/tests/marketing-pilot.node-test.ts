import test from "node:test";
import assert from "node:assert/strict";
import { buildPilot, PILOT_PRIORITY } from "../src/marketing-pilot.ts";
import { template, type ProductKey } from "../src/marketing-profile.ts";
import { buildCalendar, type Channel } from "../src/campaign-intelligence.ts";
import { buildCreative } from "../src/creative-orchestration.ts";
const channels: Channel[] = ["youtube_shorts","instagram_reels","facebook_reels"];
const start="2027-01-01", kit="owned-kit", revision="fixture-revision";
function profile(key:ProductKey="ai-blueprint") {
 return {...template(key),businessId:"fixture",storeProductId:key==="ai-blueprint"?"store-fixture":null,release:"live" as const,goal:"awareness" as const,audience:"Small business",facts:"Verified fact one\nVerified fact two",cta:"Explore details",destination:"https://example.com"};
}
test("M8 plans three distinct dates from the existing renderer-compatible calendar",()=>{
 const p=profile(),pack=buildPilot(p,kit,revision,start,channels);
 assert.deepEqual(pack.drafts.map(d=>d.day),[1,8,13]);
 assert.deepEqual(pack.drafts.map(d=>d.creative.calendarDate),["2027-01-01","2027-01-08","2027-01-13"]);
 for(const d of pack.drafts) assert.deepEqual(d.creative,buildCreative({profile:p,item:buildCalendar(p,start,channels)[d.day-1],kitId:kit,revision,duration:30,hookId:d.hookId,fact:d.creative.selectedFact}));
});
test("M8 does not invent metrics, approval or publish state and deduplicates channels",()=>{
 const pack=buildPilot(profile(),kit,revision,start,[...channels,channels[0]]);
 assert.equal(pack.status,"not_approved"); assert.equal(pack.publishingMode,"dry-run");assert.deepEqual(pack.channels,channels);
 assert.equal(pack.mediaPolicy,"owned_uploads_only");assert.equal(pack.measurement.views,null);assert.ok(pack.drafts.every(d=>d.creative.status==="not_approved"));
});
test("M8 all four product campaigns preserve verified fact, locale, release and CTA",()=>{
 for(const {product} of PILOT_PRIORITY){
  const p={...profile(product),language:"te" as const, facts:"నమూనా సమాచారం"};
  const pack=buildPilot(p,kit,revision,start,channels);
  for(const {creative} of pack.drafts){assert.equal(creative.productKey,product);assert.equal(creative.language,"te");assert.equal(creative.selectedFact,p.facts);assert.equal(creative.destination,p.destination);assert.equal(creative.cta,p.cta);}
 }
});
test("M8 rejects unknown release, incompatible goal, invalid links and missing store mapping or channels",()=>{
 for(const p of [{...profile(),release:"unknown"}, {...profile(),release:"preview",goal:"purchase"},{...profile(),storeProductId:null},{...profile(),destination:"http://example.com"},{...profile(),facts:" "}]) assert.throws(()=>buildPilot(p as ReturnType<typeof profile>,kit,revision,start,channels));
 assert.throws(()=>buildPilot(profile(),kit,revision,start,[]));assert.throws(()=>buildPilot(profile(),kit,revision,"2027-02-30",channels));
});
