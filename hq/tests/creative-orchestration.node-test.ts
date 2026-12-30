import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS, template } from "../src/marketing-profile.ts";
import { buildCalendar, CHANNELS } from "../src/campaign-intelligence.ts";
import { buildCreative, draftSrt, factChoices, hookVariants, promoSceneHandoff, qualityFindings, validAsset, type AssetRef } from "../src/creative-orchestration.ts";

const p = { ...template("shubhodayam"), businessId:"fixture-business", release:"closed_beta" as const, goal:"beta_recruitment" as const, language:"te" as const, audience:"Telugu families", facts:"తెలుగులో నమూనా సమాచారం\nSecond fixture fact", cta:"పరీక్షలో పాల్గొనండి", destination:"https://example.com/test" };
const item = buildCalendar(p,"2026-12-31",[...CHANNELS])[0];
const input = {profile:p,item,kitId:"kit-fixture",revision:"rev-fixture",duration:30 as const,hookId:"curiosity" as const,fact:factChoices(p)[0]};
const demo: AssetRef = {role:"demo",fileName:"fixture.png",mime:"image/png",size:1024,lastModified:1};
test("all products, languages, durations produce exact continuous six-beat drafts",()=>{
  for(const key of Object.keys(PRODUCTS) as (keyof typeof PRODUCTS)[]){
    for(const language of ["en","te"] as const){
      const profile = {...p,productKey:key,language,storeProductId:key==="ai-blueprint"?"book-fixture":null};
      const concept=buildCalendar(profile,"2026-12-31",[...CHANNELS])[2];
      for(const duration of [30,60] as const){
        const plan=buildCreative({...input,profile,item:concept,duration});
        assert.equal(plan.status,"not_approved");assert.equal(plan.productKey,key);assert.equal(plan.language,language);assert.equal(plan.durationSec,duration);
        assert.equal(plan.scenes.length,6);assert.equal(plan.scenes[0].startSec,0);assert.equal(plan.scenes.at(-1)?.endSec,duration);
        assert.ok(plan.scenes.every((s,i)=>s.startSec===(i?plan.scenes[i-1].endSec:0)&&s.endSec>s.startSec));
        assert.equal(plan.scenes[3].voiceover,input.fact);assert.equal(plan.scenes[5].voiceover,p.cta);assert.equal(plan.destination,p.destination);
        assert.equal(plan.selectedHook.text,hookVariants(profile,concept.theme)[2].text);
      }
    }
  }
});
test("hooks distinct and fact choices bounded, exact and deduplicated",()=>{
  assert.equal(new Set(hookVariants(p,item.theme).map(h=>h.text)).size,3);
  assert.deepEqual(factChoices({...p,facts:" A\nB\n A \n\nC"}),["A","B","C"]);
  assert.throws(()=>buildCreative({...input,fact:"Unsupported claim"}));
});
test("reject changed product, CTA, release-goal combination, URL and invalid duration",()=>{
  assert.throws(()=>buildCreative({...input,item:{...item,productKey:"prodx-split"}}));
  assert.throws(()=>buildCreative({...input,item:{...item,cta:"Buy now"}}));
  assert.throws(()=>buildCreative({...input,profile:{...p,goal:"purchase"}}));
  assert.throws(()=>buildCreative({...input,profile:{...p,destination:"javascript:alert(1)"}}));
  assert.throws(()=>buildCreative({...input,profile:{...p,release:"unknown"}}));
  assert.throws(()=>buildCreative({...input,duration:45 as 30}));
});
test("local media metadata validation and production blockers",()=>{
  const plan=buildCreative(input);
  assert.ok(validAsset({name:"video.mp4",type:"video/mp4",size:10}));
  assert.equal(validAsset({name:"script.svg",type:"image/svg+xml",size:10}),false);
  assert.equal(validAsset({name:"bad.png",type:"image/png",size:21*1024*1024}),false);
  assert.equal(validAsset({name:"bad.mp4",type:"video/mp4",size:0}),false);
  assert.ok(qualityFindings(plan,[],false).some(i=>i.severity==="blocker"));
  assert.ok(qualityFindings(plan,[demo],false).some(i=>i.severity==="blocker"));
  assert.equal(qualityFindings(plan,[demo],true).filter(i=>i.severity==="blocker").length,0);
  assert.ok(qualityFindings(plan,[demo],true).some(i=>i.severity==="review"));
  assert.ok(qualityFindings(plan,[demo,demo],true).some(i=>i.severity==="blocker"));
});
test("QA flags corrupted timeline, mismatched facts and long estimated narration",()=>{
  const plan=buildCreative(input);
  const broken={...plan,scenes:plan.scenes.map((s,i)=>i===3?{...s,startSec:s.startSec+1,voiceover:"false"}:s)};
  assert.ok(qualityFindings(broken,[demo],true).filter(i=>i.severity==="blocker").length>=2);
  const long="word ".repeat(40).trim();
  const longPlan=buildCreative({...input,profile:{...p,facts:long},fact:long});
  assert.ok(qualityFindings(longPlan,[demo],true).some(i=>i.message.includes("narration may exceed")));
});
test("SRT and promo handoff retain durations, facts and CTA; no approval",()=>{
  const plan=buildCreative(input), srt=draftSrt(plan), handoff=promoSceneHandoff(plan);
  assert.equal((srt.match(/ --> /g) ?? []).length,6);assert.ok(srt.includes("00:00:00,000 --> 00:00:03,000"));
  assert.ok(srt.includes("00:00:24,000 --> 00:00:30,000"));assert.ok(srt.includes(p.cta));
  assert.equal(handoff.reduce((n,s)=>n+s.duration_sec,0),30);assert.equal(handoff[3].voiceover,input.fact);assert.equal(handoff[5].voiceover,p.cta);
  assert.equal(plan.status,"not_approved");
});
