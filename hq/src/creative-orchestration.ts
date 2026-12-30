import type { Profile } from "./marketing-profile";
import type { CalendarItem, Channel } from "./campaign-intelligence";

export const DURATIONS = [30, 60] as const;
export type Duration = typeof DURATIONS[number];
export const ROLES = ["hook", "problem", "solution", "demo", "payoff", "cta"] as const;
export type Role = typeof ROLES[number];
export type Hook = { id: "question" | "relatable" | "curiosity"; text: string };
export type Scene = { n: number; role: Role; startSec: number; endSec: number; voiceover: string; overlay: string; shotType: "a_roll" | "b_roll" | "product_demo" | "end_card"; visual: string; transition: "cut" | "fade" };
export type AssetRef = { role: Role; fileName: string; mime: string; size: number; lastModified: number };
export type Creative = { version: 1; kind: "creative_draft"; status: "not_approved"; kitId: string; briefRevision: string; productKey: Profile["productKey"]; language: Profile["language"]; release: Profile["release"]; goal: Profile["goal"]; calendarDate: string; theme: string; format: string; audience: string; selectedFact: string; selectedHook: Hook; cta: string; destination: string; channels: Channel[]; durationSec: Duration; aspect: "9:16"; width: 1080; height: 1920; scenes: Scene[]; voiceoverScript: string; caption: string; thumbnailText: string; thumbnailConcept: string };
const TEXT: Record<Profile["productKey"], { name: string; en: [string,string,string,string,string]; te: [string,string,string,string,string] }> = {
  creatorflow: { name: "CreatorFlow AI", en: ["Struggling to start a short video?", "A blank timeline can feel overwhelming.", "What should go into your next reel?", "Start with one clear idea before choosing visuals.", "Review your creative plan before recording."], te: ["షార్ట్ వీడియో ఎలా మొదలు పెట్టాలో తెలియట్లేదా?", "ఖాళీ టైమ్‌లైన్ చూస్తే కష్టంగా అనిపిస్తుందా?", "మీ తర్వాతి రీల్‌లో ఏముండాలి?", "ముందుగా ఒక స్పష్టమైన ఆలోచన ఎంచుకోండి.", "రికార్డింగ్ ముందు వీడియో ప్రణాళికను పరిశీలించండి."] },
  shubhodayam: { name: "Shubhodayam", en: ["What does your Telugu morning look like?", "Looking for daily information in Telugu?", "What would make your morning routine easier?", "Start with what your family needs each morning.", "See whether this fits your daily routine."], te: ["మీ తెలుగు ఉదయపు దినచర్య ఎలా ఉంటుంది?", "రోజువారీ సమాచారం తెలుగులో కావాలా?", "మీ ఉదయం మరింత సులభంగా ఎలా ఉంటుంది?", "మీ కుటుంబానికి ఉదయం ఏం అవసరమో ఆలోచించండి.", "ఇది మీ దినచర్యకు సరిపోతుందో చూడండి."] },
  "prodx-split": { name: "ProdX Split", en: ["Who paid for the last group trip?", "Group bills can get confusing.", "How do you keep shared costs clear?", "Start by checking the total and who paid.", "Review the expenses together before settling."], te: ["గత గ్రూప్ ట్రిప్ ఖర్చు ఎవరు చెల్లించారు?", "గ్రూప్ బిల్లుల లెక్కలో గందరగోళమా?", "ఉమ్మడి ఖర్చుల లెక్క స్పష్టంగా ఎలా ఉంచాలి?", "మొత్తం ఖర్చు, ఎవరు చెల్లించారో చూడండి.", "డబ్బు చెల్లించే ముందు అందరూ లెక్క చూసుకోండి."] },
  "ai-blueprint": { name: "The AI Business Automation Blueprint", en: ["Which task do you repeat every day?", "Repetitive work can fill your day.", "Where could AI fit into your workflow?", "Begin by mapping one repetitive task.", "Review the result before relying on automation."], te: ["ప్రతిరోజూ ఏ పని మళ్లీ మళ్లీ చేస్తారు?", "పునరావృత పనులు మీ సమయాన్ని తీసుకుంటున్నాయా?", "మీ వర్క్‌ఫ్లోలో AI ఎక్కడ ఉపయోగపడుతుంది?", "ముందుగా ఒక పునరావృత పనిని గుర్తించండి.", "ఆటోమేషన్‌పై ఆధారపడే ముందు ఫలితాన్ని పరిశీలించండి."] },
};
const ACTIVE_GOALS: Record<Profile["release"], readonly Profile["goal"][]> = {
  unknown: [], preview: ["awareness","early_access"], closed_beta: ["awareness","beta_recruitment"], live: ["awareness","early_access","beta_recruitment","signup","purchase"],
};
const RELEASE_LABELS = { en: { unknown: "Unconfirmed", preview: "Preview", closed_beta: "Closed beta", live: "Live" }, te: { unknown: "నిర్ధారణ కాలేదు", preview: "ప్రివ్యూ", closed_beta: "క్లోజ్డ్ బీటా", live: "అందుబాటులో ఉంది" } };
export function factChoices(profile: Profile): string[] {
  return [...new Set(profile.facts.split(/\r?\n/).map(x => x.trim()).filter(Boolean))].slice(0, 30);
}
export function hookVariants(profile: Profile, theme?: string): Hook[] {
  const t = TEXT[profile.productKey][profile.language];
  return [{id:"question",text:t[0]},{id:"relatable",text:t[1]},{id:"curiosity",text:theme ? (profile.language === "te" ? theme + " — ముందు ఏం గమనించాలి?" : theme + " — what should you check first?") : t[2]}];
}
export function buildCreative(input: { profile: Profile; item: CalendarItem; kitId: string; revision: string; duration: Duration; hookId: Hook["id"]; fact: string }): Creative {
  const { profile: p, item, kitId, revision, duration, hookId, fact } = input;
  if (!Object.hasOwn(TEXT, p.productKey) || !["en","te"].includes(p.language) || !Object.hasOwn(ACTIVE_GOALS, p.release) || !ACTIVE_GOALS[p.release].includes(p.goal)) throw new Error("Confirm valid product release and campaign goal.");
  if (!kitId || !revision || !p.businessId || !p.audience.trim() || !p.cta.trim() || !p.destination.trim() || (p.productKey === "ai-blueprint" && !p.storeProductId)) throw new Error("Complete the saved product brief first.");
  let destination: URL;
  try { destination = new URL(p.destination); } catch { throw new Error("Invalid CTA destination."); }
  if (destination.protocol !== "https:" || destination.username || destination.password) throw new Error("Invalid CTA destination.");
  if (item.productKey !== p.productKey || item.language !== p.language || item.cta !== p.cta || item.destination !== p.destination || item.status !== "draft" || !item.channels.length || item.channels.some(c => !["youtube_shorts","instagram_reels","facebook_reels"].includes(c))) throw new Error("Calendar item does not match the saved brief.");
  if (!DURATIONS.includes(duration)) throw new Error("Choose 30 or 60 seconds.");
  if (!factChoices(p).includes(fact)) throw new Error("Choose a fact verbatim from the saved brief.");
  const hooks = hookVariants(p, item.theme), hook = hooks.find(h => h.id === hookId);
  if (!hook) throw new Error("Choose a hook.");
  const te = p.language === "te", t = TEXT[p.productKey], words = t[p.language], releaseLabel = RELEASE_LABELS[p.language][p.release];
  const lengths = duration === 30 ? [3,4,5,8,4,6] : [5,8,10,17,10,10];
  const narration = [hook.text, hook.id === "relatable" ? words[2] : words[1], words[3], fact, words[4], p.cta];
  const overlays = [hook.text, te ? "సమస్యను గుర్తించండి" : "Identify the problem", t.name + " · " + releaseLabel, te ? "నిజమైన డెమో" : "Actual demo", te ? "పరిశీలించండి" : "Review the details", p.cta];
  const visuals = [
    "Original presenter close-up or kinetic title; immediate visual contrast, no fabricated statistics.",
    "Original B-roll illustrating the problem, clearly illustrative; no third-party logos or misleading comparison.",
    "Show owned product branding and its correct release state; do not imply a preview is live. Match the creative format: " + item.format + ".",
    "Use an owned screenshot or screen recording demonstrating only the selected fact. Do not simulate an unconfirmed feature.",
    "Show a genuine review step or accurate illustrative B-roll; no invented testimonial or result.",
    "Static readable CTA end card with confirmed destination; keep away from platform overlays.",
  ];
  const types: Scene["shotType"][] = ["a_roll","b_roll","b_roll","product_demo","b_roll","end_card"];
  let cursor = 0;
  const scenes = ROLES.map((role, i): Scene => {
    const startSec = cursor; cursor += lengths[i];
    return { n: i+1, role, startSec, endSec: cursor, voiceover: narration[i], overlay: overlays[i], shotType: types[i], visual: visuals[i], transition: i === 5 ? "fade" : "cut" };
  });
  return { version: 1, kind: "creative_draft", status: "not_approved", kitId, briefRevision: revision, productKey: p.productKey, language: p.language, release: p.release, goal: p.goal, calendarDate: item.date, theme: item.theme, format: item.format, audience: p.audience, selectedFact: fact, selectedHook: hook, cta: p.cta, destination: p.destination, channels: [...new Set(item.channels)], durationSec: duration, aspect: "9:16", width: 1080, height: 1920, scenes, voiceoverScript: narration.join("\n"), caption: [t.name + " · " + releaseLabel, item.theme, fact, p.cta, p.destination].join("\n"), thumbnailText: hook.text, thumbnailConcept: "Portrait cover with the selected hook and genuine product visual. No fabricated proof or claims." };
}
const MIMES = ["image/png","image/jpeg","image/webp","video/mp4","video/webm"] as const;
export function validAsset(file: { type: string; size: number; name: string }): boolean {
  return (MIMES as readonly string[]).includes(file.type) && Number.isSafeInteger(file.size) && file.size > 0 && file.size <= (file.type.startsWith("image/") ? 20 : 200) * 1024 * 1024 && !!file.name.trim() && file.name.length <= 255;
}
export type Finding = { severity: "blocker" | "review"; message: string };
export function qualityFindings(plan: Creative, assets: AssetRef[], rightsConfirmed: boolean): Finding[] {
  const issues: Finding[] = [];
  const add = (severity: Finding["severity"], message: string) => issues.push({severity,message});
  if (plan.scenes.length !== ROLES.length || plan.scenes.some((s,i) => s.role !== ROLES[i] || s.n !== i+1 || s.startSec !== (i ? plan.scenes[i-1].endSec : 0) || s.endSec <= s.startSec) || plan.scenes.at(-1)?.endSec !== plan.durationSec) add("blocker","Scene timeline has a gap, overlap or incorrect runtime.");
  if (plan.scenes.find(s=>s.role==="demo")?.voiceover !== plan.selectedFact || plan.scenes.find(s=>s.role==="cta")?.voiceover !== plan.cta) add("blocker","Demo fact or CTA differs from the selected brief.");
  if (!assets.some(a => a.role === "demo")) add("blocker","Select genuine demo media before production handoff.");
  if (assets.some(a=>!ROLES.includes(a.role)||!validAsset({name:a.fileName,type:a.mime,size:a.size})) || new Set(assets.map(a=>a.role)).size !== assets.length) add("blocker","Invalid or duplicate scene media reference.");
  if (!rightsConfirmed) add("blocker","Confirm you own or have permission to use selected media.");
  for (const s of plan.scenes) {
    if (s.voiceover.trim().split(/\s+/).length > (s.endSec-s.startSec)*2.6) add("review",`Scene ${s.n}: narration may exceed its available time; record and retime.`);
    if (Array.from(s.overlay).length > 45) add("review",`Scene ${s.n}: long overlay; check wrapping and safe zones.`);
    if (plan.language === "te" && !/[ఀ-౿]/.test(s.voiceover)) add("review",`Scene ${s.n}: confirm Telugu wording/pronunciation.`);
  }
  add("review","Human review is still required for verified facts, link, footage authenticity, language, actual subtitle timing and final playback.");
  return issues;
}
function timecode(sec: number): string {
  const h = Math.floor(sec/3600), m = Math.floor(sec/60)%60, s = sec%60;
  return [h,m,s].map(n=>String(n).padStart(2,"0")).join(":")+",000";
}
export function draftSrt(plan: Creative): string {
  return plan.scenes.map(s => `${s.n}\n${timecode(s.startSec)} --> ${timecode(s.endSec)}\n${s.voiceover.replace(/\r?\n/g," ")}\n`).join("\n");
}
// Shape matches the existing promo-video scene contract; no paid server function is invoked.
export function promoSceneHandoff(plan: Creative) {
  return plan.scenes.map(s => ({ n:s.n, role:s.role, duration_sec:s.endSec-s.startSec, on_screen_text:s.overlay, voiceover:s.voiceover, visual_prompt:s.visual, transition:s.transition }));
}
