import type { Profile } from "./marketing-profile";

// All planning output is a deterministic proposal, never a popularity prediction.
export type EvidenceMode = "saved_youtube_snapshot" | "ai_estimate" | "owner_observation" | "unverified";
export type Evidence = { platform: "youtube" | "instagram"; title: string; url: string; observedAt: string; metric: string | null; mode: EvidenceMode; note: string };
export type ResearchReport = { id: string; topic: string; createdAt: string; mode: "mixed" | "ai_estimate" | "unverified"; evidence: Evidence[]; ideas: string[] };
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const str = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";
export function validDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
function timestamp(v: unknown): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(v) || !validDate(v.slice(0, 10))) return "";
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
}
export function sourceUrl(raw: string, platform: Evidence["platform"]): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (platform === "youtube") {
      const id = host === "youtu.be" ? u.pathname.slice(1)
        : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)
          ? (u.pathname === "/watch" ? u.searchParams.get("v") : /^\/shorts\/([^/]+)\/?$/.exec(u.pathname)?.[1]) : null;
      return id && /^[\w-]{11}$/.test(id) ? "https://www.youtube.com/watch?v=" + id : null;
    }
    if (!["instagram.com", "www.instagram.com"].includes(host)) return null;
    const match = /^\/(p|reel)\/([\w-]{1,80})\/?$/.exec(u.pathname);
    return match ? "https://www.instagram.com/" + match[1] + "/" + match[2] + "/" : null;
  } catch { return null; }
}
// Never upgrade an AI-only or ambiguous report into a live-data claim.
export function summarizeReport(row: unknown): ResearchReport | null {
  const r = obj(row), findings = obj(r.findings);
  const id = str(r.id, 100), topic = str(r.topic, 200), createdAt = timestamp(r.created_at);
  if (!id || !topic || !createdAt) return null;
  const apiLabel = Array.isArray(r.sources) && r.sources.includes("youtube_data_api:v3")
    && (findings.evidenceMode === "mixed" || findings.evidenceMode === "live");
  const observedAt = timestamp(findings.generatedAt);
  const evidence: Evidence[] = [];
  if (apiLabel && observedAt && Array.isArray(findings.similarContent)) {
    const seen = new Set<string>();
    for (const raw of findings.similarContent.slice(0, 20)) {
      const v = obj(raw);
      const url = sourceUrl(str(v.url, 500), "youtube"), title = str(v.title, 300);
      if (str(v.platform, 30).toLowerCase() !== "youtube" || !url || !title || seen.has(url)) continue;
      seen.add(url);
      // Existing report uses formatted, rounded counts, and can conflate missing with zero.
      const metric = str(v.metric, 60);
      evidence.push({ platform: "youtube", title, url, observedAt,
        metric: /^[1-9]\d*(?:\.\d+)?[KM]? views$/i.test(metric) ? metric : null,
        mode: "saved_youtube_snapshot", note: "Saved API-labelled search sample; not refreshed or independently verified. Views are historical/rounded; not trend velocity." });
      if (evidence.length === 6) break;
    }
  }
  const ideas = Array.isArray(obj(findings.actionable).hooks)
    ? (obj(findings.actionable).hooks as unknown[]).slice(0, 5).map(v => str(v, 240)).filter(Boolean) : [];
  return { id, topic, createdAt, mode: evidence.length ? "mixed" : findings.evidenceMode === "ai_estimate" ? "ai_estimate" : "unverified", evidence, ideas };
}
export function ownerObservation(platform: Evidence["platform"], rawUrl: string, date: string, note: string, today: string): Evidence | null {
  const url = sourceUrl(rawUrl, platform);
  if (!url || !validDate(date) || !validDate(today) || date > today || !note.trim() || note.length > 500) return null;
  return { platform, title: "Owner observation", url, observedAt: date, metric: null, mode: "owner_observation", note: note.trim() };
}
export function istDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (x: string) => parts.find(p => p.type === x)?.value;
  return get("year") + "-" + get("month") + "-" + get("day");
}
const ANGLES: Record<Profile["productKey"], { en: string[]; te: string[] }> = {
  creatorflow: { en: ["Planning a short video", "Choosing a hook", "Organizing creative assets", "Reviewing a video draft", "Preparing social copy"], te: ["షార్ట్ వీడియో ప్రణాళిక", "ఆకట్టుకునే ప్రారంభం", "క్రియేటివ్ అంశాల నిర్వహణ", "వీడియో డ్రాఫ్ట్ పరిశీలన", "సోషల్ మీడియా కోసం కాపీ"] },
  shubhodayam: { en: ["A Telugu morning routine", "Finding daily devotional information", "Navigating a Telugu app", "Giving useful app feedback", "Testing everyday usability"], te: ["తెలుగు ఉదయపు దినచర్య", "రోజువారీ ఆధ్యాత్మిక సమాచారం", "తెలుగు యాప్ వాడకం", "యాప్‌పై ఉపయోగకరమైన అభిప్రాయం", "రోజువారీ వాడకాన్ని పరీక్షించడం"] },
  "prodx-split": { en: ["Sharing trip expenses", "Roommate bills", "Tracking group spending", "Checking who owes whom", "Planning a group settlement"], te: ["ప్రయాణ ఖర్చుల పంపకం", "రూమ్‌మేట్ల బిల్లులు", "గ్రూప్ ఖర్చుల లెక్క", "ఎవరికి ఎంత ఇవ్వాలి", "గ్రూప్ ఖర్చుల పరిష్కారం"] },
  "ai-blueprint": { en: ["Mapping repetitive tasks", "Writing a practical AI prompt", "Designing a workflow", "Checking automation outputs", "Planning an AI business process"], te: ["తరచూ చేసే పనుల గుర్తింపు", "ఉపయోగకరమైన AI ప్రాంప్ట్", "వర్క్‌ఫ్లో రూపకల్పన", "ఆటోమేషన్ ఫలితాల పరిశీలన", "AI వ్యాపార ప్రక్రియ ప్రణాళిక"] },
};
const FORMATS = [
  { id: "problem_solution", en: "Problem and solution", te: "సమస్య - పరిష్కారం", prefixEn: "What makes this harder than it needs to be?", prefixTe: "ఈ పని ఎందుకు ఇంత కష్టంగా అనిపిస్తుంది?" },
  { id: "tutorial", en: "Mini tutorial", te: "చిన్న ట్యుటోరియల్", prefixEn: "Where should you start?", prefixTe: "ఎక్కడ మొదలు పెట్టాలి?" },
  { id: "checklist", en: "Three checks", te: "మూడు ముఖ్య విషయాలు", prefixEn: "Before you start, check these three things.", prefixTe: "మొదలుపెట్టే ముందు ఈ మూడు విషయాలు చూడండి." },
  { id: "pov", en: "Relatable POV", te: "రోజువారీ అనుభవం", prefixEn: "Ever run into this situation?", prefixTe: "మీకు కూడా ఇలాంటి పరిస్థితి వచ్చిందా?" },
  { id: "faq", en: "Question and answer", te: "ప్రశ్న - సమాధానం", prefixEn: "What should you know first?", prefixTe: "ముందుగా ఏం తెలుసుకోవాలి?" },
  { id: "behind_scenes", en: "Behind the scenes", te: "తెరవెనుక విశేషాలు", prefixEn: "Here is what to look for during a review.", prefixTe: "పరిశీలన సమయంలో ఏం చూడాలో తెలుసుకోండి." },
] as const;
export const CHANNELS = ["youtube_shorts", "instagram_reels", "facebook_reels"] as const;
export type Channel = typeof CHANNELS[number];
export type CalendarItem = { date: string; day: number; phase: "discover" | "educate" | "consider"; productKey: Profile["productKey"]; language: Profile["language"]; format: string; theme: string; hook: string; visual: string; cta: string; destination: string; channels: Channel[]; seconds: number; status: "draft" };
export function buildCalendar(profile: Profile, start: string, channels: Channel[]): CalendarItem[] {
  if (!validDate(start) || !channels.length || channels.some(c => !CHANNELS.includes(c))) throw new Error("Choose a valid start date and destination platforms.");
  if (!Object.hasOwn(ANGLES, profile.productKey) || !["en", "te"].includes(profile.language)) throw new Error("Invalid product or language.");
  const te = profile.language === "te", angles = ANGLES[profile.productKey][profile.language];
  return Array.from({ length: 30 }, (_, i): CalendarItem => {
    const date = new Date(start + "T00:00:00Z"); date.setUTCDate(date.getUTCDate() + i);
    const format = FORMATS[Math.floor(i / 5)], theme = angles[i % 5];
    return { date: date.toISOString().slice(0, 10), day: i + 1, phase: i < 10 ? "discover" : i < 20 ? "educate" : "consider",
      productKey: profile.productKey, language: profile.language, format: te ? format.te : format.en, theme,
      hook: (te ? format.prefixTe : format.prefixEn) + " " + theme,
      visual: te ? "నిర్ధారించిన వివరాలకు సరిపోయే స్వంత స్క్రీన్ రికార్డింగ్ లేదా అసలు బీ-రోల్ మాత్రమే." : "Use owned screen recordings or original B-roll that match confirmed facts; conceptual visuals must be labelled.",
      cta: profile.cta, destination: profile.destination, channels: [...new Set(channels)], seconds: 30, status: "draft" };
  });
}
// Rupee inputs, exact paise arithmetic, no assumed provider rates or credit conversion.
export function parseRupees(raw: string): number | null {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw.trim())) return null;
  const [whole, fraction = ""] = raw.trim().split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function estimateCost(perVideo: string, monthlyBudget: string, videos: number) {
  const perVideoPaise = parseRupees(perVideo), budgetPaise = parseRupees(monthlyBudget);
  if (perVideoPaise === null || budgetPaise === null || !Number.isInteger(videos) || videos < 1 || videos > 30) return null;
  const totalPaise = perVideoPaise * videos;
  return { perVideoPaise, budgetPaise, totalPaise, videos, withinBudget: totalPaise <= budgetPaise };
}
