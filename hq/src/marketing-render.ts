import type { Creative, Role } from "./creative-orchestration";
import { captionParts, parseReviewedSrt, productionOptions, PRODUCT_NAMES } from "./marketing-production.ts";

const TYPES = {"image/png":"png","image/jpeg":"jpg","image/webp":"webp","video/mp4":"mp4","video/webm":"webm","audio/mpeg":"mp3","audio/wav":"wav","audio/mp4":"m4a","audio/webm":"webm"} as const;
export type RenderMedia = { role: Role | "narration" | "music"; mime: string; size: number };
export const MAX_RENDER_BYTES = 50*1024*1024;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mediaValid(m: RenderMedia): boolean {
  return !!m && Object.hasOwn(TYPES,m.mime) && Number.isSafeInteger(m.size) && m.size > 0 && m.size <= MAX_RENDER_BYTES
    && ((m.role === "narration" || m.role === "music") ? m.mime.startsWith("audio/") : ["hook","problem","solution","demo","payoff","cta"].includes(m.role) && /^(image|video)\//.test(m.mime));
}
export function mediaPath(owner: string, projectId: string, m: RenderMedia): string {
  if (!UUID.test(owner)||!UUID.test(projectId)||!mediaValid(m)) throw new Error("Invalid render media");
  return owner+"/hq-marketing/"+projectId+"/"+m.role+"."+TYPES[m.mime as keyof typeof TYPES];
}
export function wrapOverlay(text:string):string {
  const words=text.trim().split(/\s+/);
  if(!text.trim()||words.some(w=>Array.from(w).length>28))throw new Error("Shorten overlay words before rendering");
  const lines:string[]=[];
  for(const word of words){
    const last=lines.at(-1);
    if(last&&Array.from(last+" "+word).length<=28)lines[lines.length-1]=last+" "+word;
    else lines.push(word);
  }
  if(lines.length>3)throw new Error("Shorten overlay to three short lines before rendering");
  return lines.join("\n");
}
type RenderScene={path:string;sceneId:string;kind:"image"|"clip";frames:number;trimFrame:number;nativeGain:number;movement:"static"|"push"|"pull"|"pan-left"|"pan-right";entrance:"cut";overlay?:string};
export function renderManifest(owner: string, projectId: string, plan: Creative, media: RenderMedia[], rights: boolean, settings?:unknown) {
  const options=productionOptions(settings);
  if (!rights || !Array.isArray(media) || media.length < 6 || media.length > 8 || media.some(m=>!mediaValid(m)) || new Set(media.map(m=>m.role)).size!==media.length) throw new Error("Select six valid owned scene files and confirm rights");
  if (plan.status!=="not_approved" || ![30,60].includes(plan.durationSec) || plan.scenes.length!==6 || plan.scenes.some((s,i)=>s.role!==["hook","problem","solution","demo","payoff","cta"][i] || s.startSec!==(i?plan.scenes[i-1].endSec:0) || !Number.isInteger(s.startSec)||!Number.isInteger(s.endSec)||s.endSec<=s.startSec||s.endSec-s.startSec>30) || plan.scenes.at(-1)?.endSec!==plan.durationSec) throw new Error("Invalid creative timing");
  const voice=media.find(m=>m.role==="narration");
  const music=media.find(m=>m.role==="music");
  if(music&&!options.musicRights)throw new Error("Confirm music usage rights");
  if(options.captions==="timed"&&!voice)throw new Error("Select the narration before timing subtitles");
  const cues=options.captions==="timed"?parseReviewedSrt(options.srt,plan):[];
  const scenes=plan.scenes.flatMap<RenderScene>(s=>{
    const m=media.find(m=>m.role===s.role);
    if(!m) throw new Error("Missing scene media");
    const image=m.mime.startsWith("image/");
    const base={path:mediaPath(owner,projectId,m),kind:image?"image" as const:"clip" as const,nativeGain:0,entrance:"cut" as const};
    if(options.captions==="timed")return captionParts(s.startSec*30,s.endSec*30,cues).map((part,i)=>({...base,sceneId:s.role+"-part-"+(i+1),frames:part.endFrame-part.startFrame,trimFrame:image?0:part.startFrame-s.startSec*30,movement:"static" as const,...(part.text?{overlay:wrapOverlay(part.text)}:{})}));
    const overlay=wrapOverlay(options.brandEndCard&&s.role==="cta"?PRODUCT_NAMES[plan.productKey]+" · "+s.overlay:s.overlay);
    const movement:RenderScene["movement"]=options.motion==="gentle"&&image?(s.role==="hook"?"push":s.role==="problem"?"pan-left":s.role==="payoff"?"pull":"static"):"static";
    return [{...base,sceneId:s.role,frames:(s.endSec-s.startSec)*30,trimFrame:0,movement,overlay}];
  });
  if(scenes.length>40)throw new Error("Too many caption cuts; reduce cue count");
  const audio=[
    ...(voice?[{path:mediaPath(owner,projectId,voice),track:"narration" as const,startFrame:0,frames:plan.durationSec*30,gain:0.8,loop:false,fadeFrames:0,rate:1}]:[]),
    ...(music?[{path:mediaPath(owner,projectId,music),track:"music" as const,startFrame:0,frames:plan.durationSec*30,gain:voice?0.14:0.25,loop:true,fadeFrames:30,rate:1}]:[])
  ];
  return {version:2 as const,projectId,projectScope:"cloud" as const,resolution:"1080p" as const,fps:30 as const,aspectRatio:"9:16" as const,quality:"high" as const,fit:"fit" as const,audioSource:"separate" as const,duckMusic:true,scenes,audio};
}
export function isMarketingManifest(value: unknown,owner:string,projectId:string): boolean {
  if(!UUID.test(owner)||!UUID.test(projectId)||!value||typeof value!=="object") return false;
  const m=value as {projectId?:unknown;projectScope?:unknown;scenes?:{path?:unknown;sceneId?:unknown}[];audio?:{path?:unknown;track?:unknown}[]};
  if(m.projectId!==projectId||m.projectScope!=="cloud"||!Array.isArray(m.scenes)||m.scenes.length<6||m.scenes.length>40||!Array.isArray(m.audio)||m.audio.length>2)return false;
  const prefix=owner+"/hq-marketing/"+projectId+"/";
  const roles=["hook","problem","solution","demo","payoff","cta"];
  const imageExt=["png","jpg","webp","mp4","webm"],audioExt=["mp3","wav","m4a","webm"];
  const names=(role:string,exts:string[])=>exts.map(ext=>prefix+role+"."+ext);
  const seen:string[]=[];
  for(const s of m.scenes){
    if(typeof s?.sceneId!=="string")return false;
    const role=roles.find(r=>s.sceneId===r||(typeof s.sceneId==="string"&&new RegExp("^"+r+"-part-[1-9][0-9]*$").test(s.sceneId)));
    if(!role||typeof s.path!=="string"||!names(role,imageExt).includes(s.path))return false;
    if(seen.at(-1)!==role)seen.push(role);
  }
  return seen.join(",")===roles.join(",")&&new Set(m.audio.map(t=>t?.track)).size===m.audio.length&&m.audio.every(t=>(t?.track==="narration"||t?.track==="music")&&typeof t.path==="string"&&names(t.track,audioExt).includes(t.path));
}
