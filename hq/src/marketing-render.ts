import type { Creative, Role } from "./creative-orchestration";

const TYPES = {"image/png":"png","image/jpeg":"jpg","image/webp":"webp","video/mp4":"mp4","video/webm":"webm","audio/mpeg":"mp3","audio/wav":"wav","audio/mp4":"m4a","audio/webm":"webm"} as const;
export type RenderMedia = { role: Role | "narration"; mime: string; size: number };
export const MAX_RENDER_BYTES = 50*1024*1024;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mediaValid(m: RenderMedia): boolean {
  return !!m && Object.hasOwn(TYPES,m.mime) && Number.isSafeInteger(m.size) && m.size > 0 && m.size <= MAX_RENDER_BYTES
    && (m.role === "narration" ? m.mime.startsWith("audio/") : ["hook","problem","solution","demo","payoff","cta"].includes(m.role) && /^(image|video)\//.test(m.mime));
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
export function renderManifest(owner: string, projectId: string, plan: Creative, media: RenderMedia[], rights: boolean) {
  if (!rights || !Array.isArray(media) || media.length < 6 || media.length > 7 || media.some(m=>!mediaValid(m)) || new Set(media.map(m=>m.role)).size!==media.length) throw new Error("Select six valid owned scene files and confirm rights");
  if (plan.status!=="not_approved" || ![30,60].includes(plan.durationSec) || plan.scenes.length!==6 || plan.scenes.some((s,i)=>s.role!==["hook","problem","solution","demo","payoff","cta"][i] || s.startSec!==(i?plan.scenes[i-1].endSec:0) || !Number.isInteger(s.startSec)||!Number.isInteger(s.endSec)||s.endSec<=s.startSec||s.endSec-s.startSec>30) || plan.scenes.at(-1)?.endSec!==plan.durationSec) throw new Error("Invalid creative timing");
  const scenes=plan.scenes.map(s=>{
    const m=media.find(m=>m.role===s.role);
    if(!m) throw new Error("Missing scene media");
    const overlay=wrapOverlay(s.overlay);
    return {path:mediaPath(owner,projectId,m),sceneId:s.role,kind:m.mime.startsWith("image/")?"image" as const:"clip" as const,frames:(s.endSec-s.startSec)*30,trimFrame:0,nativeGain:0,movement:"static" as const,entrance:"cut" as const,overlay};
  });
  const voice=media.find(m=>m.role==="narration");
  return {version:2 as const,projectId,projectScope:"cloud" as const,resolution:"1080p" as const,fps:30 as const,aspectRatio:"9:16" as const,quality:"high" as const,fit:"fit" as const,audioSource:"separate" as const,duckMusic:true,scenes,audio:voice?[{path:mediaPath(owner,projectId,voice),track:"narration" as const,startFrame:0,frames:plan.durationSec*30,gain:0.8,loop:false,fadeFrames:0,rate:1}]:[]};
}
export function isMarketingManifest(value: unknown,owner:string,projectId:string): boolean {
  if(!UUID.test(owner)||!UUID.test(projectId)||!value||typeof value!=="object") return false;
  const m=value as {projectId?:unknown;projectScope?:unknown;scenes?:{path?:unknown}[];audio?:{path?:unknown}[]};
  return m.projectId===projectId&&m.projectScope==="cloud"&&Array.isArray(m.scenes)&&m.scenes.length===6&&Array.isArray(m.audio)&&[...m.scenes,...m.audio].every(x=>typeof x?.path==="string"&&x.path.startsWith(owner+"/hq-marketing/"+projectId+"/"));
}
