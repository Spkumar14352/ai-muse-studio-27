import type { Creative } from "./creative-orchestration";

export type MediaRole = "hook" | "problem" | "payoff" | "narration";
export type MediaTask = { role: MediaRole; kind: "image" | "voice"; text: string; language: "English" | "Telugu" };
const SUBJECTS: Record<Creative["productKey"], string> = {
  creatorflow: "a creator planning a short video at a desk",
  shubhodayam: "a peaceful everyday morning routine in an Indian home",
  "prodx-split": "friends organizing shared expenses around a table",
  "ai-blueprint": "a small business owner organizing repetitive office work",
};
export function mediaTasks(plan: Creative): MediaTask[] {
  const language = plan.language === "te" ? "Telugu" : "English";
  const common = "Original illustrative portrait 9:16 editorial photograph, natural light, no readable text, no logos, no screens showing software, no testimonials or claimed results. ";
  const tasks: MediaTask[] = [
    {role:"hook",kind:"image",language,text:common+"Attention-grabbing close-up of "+SUBJECTS[plan.productKey]+"."},
    {role:"problem",kind:"image",language,text:common+"Illustrate an everyday challenge for "+SUBJECTS[plan.productKey]+"."},
    {role:"payoff",kind:"image",language,text:common+"Illustrate reviewing the details calmly: "+SUBJECTS[plan.productKey]+"."},
  ];
  const script=plan.voiceoverScript.trim();
  if(script.length>0&&script.length<=800)tasks.push({role:"narration",kind:"voice",language,text:script});
  return tasks;
}
export const MEDIA_MIMES = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp","audio/mpeg":"mp3"} as const;
export const MAX_AI_BYTES=20*1024*1024;
export function mediaMime(role:MediaRole,mime:string):boolean {
  return Object.hasOwn(MEDIA_MIMES,mime)&&(role==="narration"?mime==="audio/mpeg":mime.startsWith("image/"));
}
