import test from "node:test";
import assert from "node:assert/strict";
import { mediaTasks, mediaMime } from "../src/marketing-media.ts";
import { buildCreative } from "../src/creative-orchestration.ts";
import { template } from "../src/marketing-profile.ts";
import { buildCalendar, CHANNELS } from "../src/campaign-intelligence.ts";
const profile={...template("prodx-split"),businessId:"fixture",release:"preview" as const,goal:"awareness" as const,audience:"Friends",facts:"Fixture fact",cta:"See the preview",destination:"https://example.com"};
function plan(language:"en"|"te"="en"){
  const p={...profile,language};
  return buildCreative({profile:p,item:buildCalendar(p,"2026-12-31",[...CHANNELS])[0],kitId:"fixture",revision:"fixture",duration:30,hookId:"question",fact:p.facts});
}
test("only illustrative roles can generate images; actual demo and CTA excluded",()=>{
  const image=mediaTasks(plan()).filter(t=>t.kind==="image");
  assert.deepEqual(image.map(t=>t.role),["hook","problem","payoff"]);
  assert.ok(image.every(t=>t.text.includes("no logos")&&t.text.includes("no screens showing software")&&t.text.includes("9:16")));
});
test("full narration uses plan language and exact script",()=>{
  for(const lang of ["en","te"] as const){
    const p=plan(lang),voice=mediaTasks(p).find(t=>t.role==="narration");
    assert.equal(voice?.text,p.voiceoverScript);
    assert.equal(voice?.language,lang==="te"?"Telugu":"English");
  }
});
test("over-cap narration omitted instead of truncated",()=>{
  const p=plan();assert.ok(mediaTasks({...p,voiceoverScript:"a".repeat(800)}).some(t=>t.role==="narration"));
  for(const script of ["","a".repeat(801)])assert.ok(!mediaTasks({...p,voiceoverScript:script}).some(t=>t.role==="narration"));
});
test("media type allowlist excludes SVG, remote video, nonaudio narration",()=>{
  assert.equal(mediaMime("hook","image/jpeg"),true);assert.equal(mediaMime("narration","audio/mpeg"),true);
  for(const mime of ["image/svg+xml","text/html","video/mp4","audio/mpeg"])assert.equal(mediaMime("problem",mime),false);
  assert.equal(mediaMime("narration","image/png"),false);
});
