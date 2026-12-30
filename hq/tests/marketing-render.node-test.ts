import test from "node:test";
import assert from "node:assert/strict";
import {template} from "../src/marketing-profile.ts";
import {buildCalendar,CHANNELS} from "../src/campaign-intelligence.ts";
import {buildCreative,ROLES} from "../src/creative-orchestration.ts";
import {renderManifest,mediaPath,mediaValid,isMarketingManifest,wrapOverlay,MAX_RENDER_BYTES,type RenderMedia} from "../src/marketing-render.ts";
const owner="11111111-1111-4111-8111-111111111111",project="22222222-2222-4222-8222-222222222222";
const profile={...template("shubhodayam"),businessId:"b",release:"closed_beta" as const,goal:"beta_recruitment" as const,audience:"Telugu families",facts:"Fixture fact",cta:"Join beta",destination:"https://example.com"};
const item=buildCalendar(profile,"2026-12-31",[...CHANNELS])[0];
const plan=buildCreative({profile,item,kitId:"kit",revision:"rev",duration:30,hookId:"question",fact:profile.facts});
const media=ROLES.map(role=>({role,mime:"image/png",size:100}));
test("1080p 30fps vertical worker v2 manifest, exact 900 frames, no native audio",()=>{
 const m=renderManifest(owner,project,plan,media,true);
 assert.equal(m.version,2);assert.equal(m.resolution,"1080p");assert.equal(m.aspectRatio,"9:16");assert.equal(m.fps,30);
 assert.equal(m.scenes.reduce((n,s)=>n+s.frames,0),900);assert.ok(m.scenes.every(s=>s.nativeGain===0&&s.path.startsWith(owner+"/hq-marketing/"+project+"/")));assert.equal(m.audio.length,0);
 assert.ok(isMarketingManifest(m,owner,project));assert.equal(isMarketingManifest(m,project,project),false);
});
test("optional owned narration maps to exactly runtime, native clip stays muted",()=>{
 const extended=buildCreative({profile,item,kitId:"kit",revision:"rev",duration:60,hookId:"question",fact:profile.facts});
 const m=renderManifest(owner,project,extended,[...media,{role:"narration",mime:"audio/wav",size:2048}],true);
 assert.equal(m.scenes.reduce((n,s)=>n+s.frames,0),1800);assert.equal(m.audio[0].frames,1800);assert.equal(m.audio[0].gain,.8);
});
test("missing, duplicate, oversize, wrong mime, rights and foreign namespace rejected",()=>{
 assert.throws(()=>renderManifest(owner,project,plan,media.slice(1),true));assert.throws(()=>renderManifest(owner,project,plan,[...media,media[0]],true));
 assert.throws(()=>renderManifest(owner,project,plan,media,false));assert.throws(()=>mediaPath("../evil",project,media[0]));
 assert.equal(mediaValid({role:"demo",mime:"image/svg+xml",size:100}),false);assert.equal(mediaValid({role:"demo",mime:"video/mp4",size:MAX_RENDER_BYTES+1}),false);
 assert.equal(mediaValid({role:"narration",mime:"image/png",size:100}),false);assert.equal(mediaValid(null as unknown as RenderMedia),false);
});
test("stale or malformed timelines and foreign paths are not valid render inputs",()=>{
 assert.throws(()=>renderManifest(owner,project,{...plan,scenes:plan.scenes.map((s,i)=>i===1?{...s,startSec:1}:s)},media,true));
 const m=renderManifest(owner,project,plan,media,true);
 assert.equal(isMarketingManifest({...m,scenes:m.scenes.map((s,i)=>i===0?{...s,path:"other/path.png"}:s)},owner,project),false);
});
test("wrap keeps content and caps lines; rejects excessively long overlays",()=>{
 const txt="The AI Business Automation Blueprint · Live";
 assert.equal(wrapOverlay(txt).replace(/\n/g," "),txt);
 assert.ok(wrapOverlay(txt).split("\n").every(l=>Array.from(l).length<=28));
 assert.throws(()=>wrapOverlay("x".repeat(29)));assert.throws(()=>wrapOverlay("word ".repeat(30)));
});
