import { buildCalendar, CHANNELS, validDate, type Channel } from "./campaign-intelligence.ts";
import { buildCreative, factChoices, type Hook } from "./creative-orchestration.ts";
import { parseProfile, type Profile } from "./marketing-profile.ts";

export const PILOT_PRIORITY = [
  { product: "ai-blueprint", objective: "Sales pilot after storefront and offer verification" },
  { product: "shubhodayam", objective: "Beta recruitment only after confirming test eligibility and link" },
  { product: "prodx-split", objective: "Preview awareness; do not claim general availability" },
  { product: "creatorflow", objective: "Product awareness using confirmed capabilities" },
] as const;

const PICKS: { day: number; hookId: Hook["id"]; intent: string }[] = [
  { day: 1, hookId: "question", intent: "Problem and introduction" },
  { day: 8, hookId: "curiosity", intent: "Practical tutorial" },
  { day: 13, hookId: "relatable", intent: "Checklist and consideration" },
];

// Build from the same calendar and creative primitives as the render API.
// No new claims, generated media, server writes, external calls or approval.
export function buildPilot(profile: Profile, kitId: string, revision: string, start: string, channels: Channel[]) {
  const p = parseProfile(profile);
  if (!p || !kitId || !revision || !validDate(start) || !channels.length || channels.some(c => !CHANNELS.includes(c))
    || !p.businessId || !p.audience || !p.cta || !p.destination || !p.facts || (p.productKey === "ai-blueprint" && !p.storeProductId)) throw new Error("Complete the verified product brief first.");
  const facts = factChoices(p);
  const calendar = buildCalendar(p, start, channels);
  const drafts = PICKS.map((pick, i) => {
    const selectedFact = facts[i % facts.length];
    const creative = buildCreative({profile:p,item:calendar[pick.day-1],kitId,revision,duration:30,hookId:pick.hookId,fact:selectedFact});
    return {...pick, creative};
  });
  return {
    version: 1 as const, kind: "pilot_campaign_draft" as const, status: "not_approved" as const,
    publishingMode: "dry-run" as const, mediaPolicy: "owned_uploads_only" as const,
    productKey:p.productKey, kitId, briefRevision:revision, timezone:"Asia/Kolkata", start,
    channels: [...new Set(channels)], drafts,
    measurement: { source: "manual_external_after_real_publication", views: null, likes: null, comments: null, shares: null, clicks: null },
  };
}
