import test from "node:test";
import assert from "node:assert/strict";
import {enabledChannels,publishOptions,readPublication,replaceEntry,type PublishEntry} from "../src/marketing-publish.ts";
import {publishProvider} from "../../src/lib/hq/publish-provider.server.ts";
import {performanceRevisionGuard} from "../../src/lib/hq/performance-guard.server.ts";
const options={visibility:"private" as const,madeForKids:false,synthetic:false,shareToFeed:false};
const input={channel:"youtube_shorts" as const,accountId:"abc",token:"secret",title:"Title",caption:"Caption",options,graph:"https://graph.facebook.com/v23.0",video:new Blob(["mp4"],{type:"video/mp4"})};
const json=(o:unknown)=>new Response(JSON.stringify(o),{status:200});
test("M10 gate defaults off, requires production and channel opt-in",()=>{
 assert.deepEqual(enabledChannels({}),[]);
 assert.deepEqual(enabledChannels({VERCEL_ENV:"preview",HQ_MARKETING_LIVE_PUBLISH_ENABLED:"true",HQ_MARKETING_LIVE_YOUTUBE_ENABLED:"true"}),[]);
 assert.deepEqual(enabledChannels({VERCEL_ENV:"production",HQ_MARKETING_LIVE_PUBLISH_ENABLED:"true",HQ_MARKETING_LIVE_YOUTUBE_ENABLED:"true"}),["youtube_shorts"]);
});
test("M10 options require explicit audience and disclosure; Meta blocked when synthetic",()=>{
 assert.throws(()=>publishOptions({visibility:"private"},"youtube_shorts"));
 assert.throws(()=>publishOptions({...options,visibility:"public",synthetic:true},"instagram_reels"));
 assert.deepEqual(publishOptions(options,"youtube_shorts"),options);
});
test("M10 publication state fail-closed and guards in-flight writes",()=>{
 const e:PublishEntry={channel:"youtube_shorts",accountId:"abc",connectionId:"connection",approvalRevision:1,scheduleRevision:2,options,state:"in_flight",startedAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
 const p=replaceEntry(null,e);assert.deepEqual(readPublication(p),p);
 assert.throws(()=>readPublication({...p,entries:[e,e]}));
 assert.throws(()=>performanceRevisionGuard({}, {hq_publication:p}));
 assert.throws(()=>readPublication({...p,entries:[{...e,state:"submitted"}]}));
});
test("M10 YouTube resumable upload uses selected private visibility and no retry",async()=>{
 const calls:{url:string;init?:RequestInit}[]=[];
 const fetcher:typeof fetch=async(url,init)=>{calls.push({url:String(url),init});return calls.length===1?new Response(null,{headers:{Location:"https://www.googleapis.com/upload/youtube/v3/videos?upload_id=mock"}}):json({id:"mock_video",snippet:{channelId:"abc"}});};
 assert.deepEqual(await publishProvider(input,fetcher),{state:"submitted",providerId:"mock_video"});
 assert.equal(calls.length,2);assert.equal(JSON.parse(String(calls[0].init?.body)).status.privacyStatus,"private");assert.equal(calls[1].init?.method,"PUT");
});
test("M10 untrusted upload URL rejected and failed upload is never retried",async()=>{
 let calls=0;await assert.rejects(publishProvider(input,async()=>{calls++;return new Response(null,{headers:{Location:"https://evil.invalid/upload/youtube/v3/videos"}});}));
 assert.equal(calls,1);
 calls=0;await assert.rejects(publishProvider(input,async()=>{calls++;return new Response(null,{status:503});}));assert.equal(calls,1);
});
test("M10 Instagram separates creation, processing and explicit final publish",async()=>{
 const i={...input,channel:"instagram_reels" as const,accountId:"123",options:{...options,visibility:"public" as const},url:"https://storage.invalid/signed"};
 const calls:string[]=[];const mock:typeof fetch=async(u)=>{calls.push(String(u));return json({id:"12345"});};
 assert.deepEqual(await publishProvider(i,mock),{state:"processing",providerId:"12345"});assert.equal(calls.length,1);
 assert.deepEqual(await publishProvider({...i,container:"12345"},async()=>json({status_code:"IN_PROGRESS"})),{state:"processing",providerId:"12345"});
 let n=0;assert.deepEqual(await publishProvider({...i,container:"12345"},async()=>++n===1?json({status_code:"FINISHED"}):json({id:"678"})),{state:"submitted",providerId:"678"});assert.equal(n,2);
});
test("M10 Facebook uses dedicated Page Reels endpoints; upload ack required",async()=>{
 const i={...input,channel:"facebook_reels" as const,accountId:"123",options:{...options,visibility:"public" as const},url:"https://storage.invalid/signed"};
 const calls:string[]=[];const mock:typeof fetch=async(u)=>{calls.push(String(u));return calls.length===1?json({video_id:"1234",upload_url:"https://rupload.facebook.com/video-upload/mock"}):json({success:true});};
 assert.deepEqual(await publishProvider(i,mock),{state:"submitted",providerId:"1234"});assert.equal(calls.length,3);assert.match(calls[0],/123\/video_reels$/);assert.match(calls[2],/123\/video_reels$/);
});
