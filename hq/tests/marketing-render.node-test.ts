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

import { draftSrt } from "../src/creative-orchestration.ts";
import { DEFAULT_PRODUCTION, parseReviewedSrt } from "../src/marketing-production.ts";
test("gentle motion applies only to allowed illustrative stills; no demo manipulation",()=>{
 const mixed=media.map(m=>m.role==="problem"?{...m,mime:"video/mp4"}:m);
 const r=renderManifest(owner,project,plan,mixed,true,{...DEFAULT_PRODUCTION,motion:"gentle"});
 assert.equal(r.scenes[0].movement,"push");assert.equal(r.scenes[1].movement,"static");assert.equal(r.scenes[3].movement,"static");assert.equal(r.scenes[4].movement,"pull");
 assert.ok(r.scenes.every(s=>s.entrance==="cut"&&s.nativeGain===0));
});
test("music requires explicit rights and uses low gain, loop, fade and ducking",()=>{
 const withMusic:RenderMedia[]=[...media,{role:"music",mime:"audio/wav",size:100},{role:"narration",mime:"audio/mpeg",size:100}];
 assert.throws(()=>renderManifest(owner,project,plan,withMusic,true));
 const r=renderManifest(owner,project,plan,withMusic,true,{...DEFAULT_PRODUCTION,musicRights:true});
 assert.equal(r.audio.length,2);assert.equal(r.audio[1].gain,.14);assert.equal(r.audio[1].loop,true);assert.equal(r.audio[1].fadeFrames,30);assert.equal(r.duckMusic,true);
 assert.ok(isMarketingManifest(r,owner,project));
 assert.equal(mediaValid({role:"music",mime:"video/mp4",size:100}),false);
});
test("timed caption cues split across source scenes while preserving total frames",()=>{
 const srt=draftSrt(plan).replace("00:00:03,000","00:00:02,500");
 const mixed:RenderMedia[]=[...media.map(m=>m.role==="hook"?{...m,mime:"video/mp4"}:m),{role:"narration",mime:"audio/wav",size:100}];
 const r=renderManifest(owner,project,plan,mixed,true,{...DEFAULT_PRODUCTION,captions:"timed",srt});
 assert.equal(r.scenes.reduce((sum,s)=>sum+s.frames,0),900);
 assert.equal(r.scenes[0].frames,75);assert.equal(r.scenes[1].frames,15);assert.equal(r.scenes[1].trimFrame,75);assert.equal(r.scenes[1].overlay,undefined);
 assert.ok(r.scenes.every(s=>s.movement==="static"));
 assert.ok(isMarketingManifest(r,owner,project));
 assert.equal(isMarketingManifest({...r,scenes:r.scenes.filter(s=>!s.sceneId.startsWith("demo"))},owner,project),false);
});
test("SRT rejects overlap, foreign text, markup, timing conflict, absent narration",()=>{
 const srt=draftSrt(plan),settings={...DEFAULT_PRODUCTION,captions:"timed" as const,srt};
 assert.equal(parseReviewedSrt(srt,plan).length,6);
 assert.throws(()=>parseReviewedSrt(srt.replace("00:00:03,000 -->","00:00:02,000 -->"),plan));
 assert.throws(()=>parseReviewedSrt(srt.replace(plan.selectedHook.text,"Fake claim"),plan));
 assert.throws(()=>parseReviewedSrt(srt.replace(plan.selectedHook.text,"<b>"+plan.selectedHook.text+"</b>"),plan));
 assert.throws(()=>renderManifest(owner,project,plan,media,true,settings));
 assert.throws(()=>renderManifest(owner,project,plan,[...media,{role:"narration",mime:"audio/mpeg",size:100}],true,{...settings,motion:"gentle"}));
 assert.throws(()=>renderManifest(owner,project,plan,media,true,{...DEFAULT_PRODUCTION,arbitrary:"yes"}));
});
test("CTA branding is derived from product identity; unknown settings blocked",()=>{
 const r=renderManifest(owner,project,plan,media,true,{...DEFAULT_PRODUCTION,brandEndCard:true});
 assert.ok(r.scenes[5].overlay?.includes("Shubhodayam"));assert.ok(r.scenes[5].overlay?.includes(plan.cta));
});
