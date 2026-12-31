import {istDate} from "./campaign-intelligence.ts";
import type {Channel} from "./campaign-intelligence";
import {PRODUCTS} from "./marketing-profile.ts";
import {summarizePilot,type PilotRow} from "./marketing-operation.ts";
export type LivePilotReport={version:1;mode:"read-only";jobId:string;channel:Channel;checkedAt:string;reviewRevision:number;scheduleRevision:number;identityStatus:"verified"|"identity-verified"|"reconnect"|"unknown";detail:string;missing:string[];tracking:"tagged"|"not-tagged";controlledPublishingEnabled:boolean;actualPublishingAuthorized:false;attributionVerified:false;writeTested:false};
export function yesterdayIST(now=new Date()){return new Date(Date.parse(istDate(now)+"T00:00:00Z")-86400000).toISOString().slice(0,10);}
export function dailyPilotReport(rows:PilotRow[],truncated:boolean,now=new Date()){
 const date=yesterdayIST(now),s=summarizePilot(rows,date);
 const product=s.products.map(p=>({...p,name:PRODUCTS[p.product],
 // Count snapshots, never sum conversions across potentially overlapping campaigns.
 campaignObservations:s.campaigns.filter(c=>c.productKey===p.product&&!!c.measurement).length,
 ambiguousCampaigns:s.campaigns.filter(c=>c.productKey===p.product&&c.ambiguous).length}));
 const lines=["CreatorFlow pilot review · "+date+" IST","Latest 300 completed HQ renders within 180 days.","Provider accepted ≠ public post. Current statuses are cohort-wide, not historical.",...(truncated?["WARNING: cohort truncated; counts partial."]:[]),...product.map(p=>p.name+": "+p.completedToday+" completed on day; "+p.submittedToday+" provider accepted on day; "+p.approved+" currently approved; "+p.simulated+" current simulations; "+p.processing+" processing; "+p.reconciliation+" reconcile; "+p.invalid+" invalid; "+p.campaignObservations+" current manual campaign observations; "+p.ambiguousCampaigns+" ambiguous."),"Unassigned completed renders: "+s.unassigned+".","No sales, revenue, platform delivery or live attribution inferred."];
 return {version:1 as const,mode:"read-only" as const,date,generatedAt:now.toISOString(),timezone:"Asia/Kolkata",cohort:"latest 300 completed jobs within 180 days",truncated,products:product,unassigned:s.unassigned,text:lines.join("\n"),actualPublishingAuthorized:false as const};
}
export type DailyPilotReport=ReturnType<typeof dailyPilotReport>;
