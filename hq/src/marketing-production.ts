import type { Creative } from "./creative-orchestration";

export type ProductionOptions = { motion: "static" | "gentle"; captions: "storyboard" | "timed"; srt: string; brandEndCard: boolean; musicRights: boolean };
export const DEFAULT_PRODUCTION: ProductionOptions = {motion:"static",captions:"storyboard",srt:"",brandEndCard:false,musicRights:false};
export const PRODUCT_NAMES: Record<Creative["productKey"], string> = {
  creatorflow:"CreatorFlow AI",shubhodayam:"Shubhodayam","prodx-split":"ProdX Split","ai-blueprint":"The AI Business Automation Blueprint",
};
export function productionOptions(input:unknown):ProductionOptions {
  if(input===undefined)return {...DEFAULT_PRODUCTION};
  if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("Invalid production settings");
  const p=input as Record<string,unknown>;
  if(Object.keys(p).length!==5||Object.keys(DEFAULT_PRODUCTION).some(k=>!Object.hasOwn(p,k))||typeof p.motion!=="string"||!["static","gentle"].includes(p.motion)||typeof p.captions!=="string"||!["storyboard","timed"].includes(p.captions)||typeof p.srt!=="string"||p.srt.length>6000||typeof p.brandEndCard!=="boolean"||typeof p.musicRights!=="boolean")throw new Error("Invalid production settings");
  if(p.captions==="timed"&&(p.motion!=="static"||p.brandEndCard))throw new Error("Timed captions require static framing and no separate branding overlay");
  if(p.captions==="storyboard"&&p.srt!=="")throw new Error("Unexpected timed caption input");
  return p as ProductionOptions;
}
export type Cue = {startFrame:number;endFrame:number;text:string};
function frame(s:string):number {
  const m=/^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(s);
  if(!m||Number(m[2])>59||Number(m[3])>59)throw new Error("Invalid SRT timecode");
  return Math.round((Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4])/1000)*30);
}
const normalized=(s:string)=>s.replace(/\s+/gu," ").trim().normalize("NFC");
export function parseReviewedSrt(srt:string,plan:Creative):Cue[]{
  if(!srt.trim()||srt.length>6000)throw new Error("Provide reviewed SRT timestamps (maximum 6000 characters)");
  const blocks=srt.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim().split(/\n[ \t]*\n+/);
  if(blocks.length>18)throw new Error("Use at most 18 caption cues");
  const cues:Cue[]=[];
  for(const [i,block] of blocks.entries()){
    const [id,timing,...lines]=block.split("\n");
    const m=/^(\d{2}:\d{2}:\d{2},\d{3}) --> (\d{2}:\d{2}:\d{2},\d{3})$/.exec(timing??"");
    if(id.trim()!==String(i+1)||!m||!lines.length)throw new Error("Use numbered SRT cues with start and end timestamps");
    const startFrame=frame(m[1]),endFrame=frame(m[2]),text=lines.join(" ").trim();
    if(!text||/[<>\u0000-\u0008\u000B-\u001F\u007F]/u.test(text)||endFrame-startFrame<15||startFrame<(cues.at(-1)?.endFrame??0)||endFrame>plan.durationSec*30)throw new Error("Captions must be plain text, non-overlapping, at least half a second and within the reel");
    cues.push({startFrame,endFrame,text});
  }
  if(normalized(cues.map(c=>c.text).join(" "))!==normalized(plan.voiceoverScript))throw new Error("Caption text must match the selected narration script exactly");
  return cues;
}
export function captionParts(startFrame:number,endFrame:number,cues:Cue[]){
  const bounds=[...new Set([startFrame,endFrame,...cues.flatMap(c=>[c.startFrame,c.endFrame]).filter(f=>f>startFrame&&f<endFrame)])].sort((a,b)=>a-b);
  return bounds.slice(0,-1).map((start,i)=>({startFrame:start,endFrame:bounds[i+1],text:cues.find(c=>c.startFrame<=start&&c.endFrame>=bounds[i+1])?.text}));
}
