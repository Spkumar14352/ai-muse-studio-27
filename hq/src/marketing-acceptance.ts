// A point-in-time hosted workflow observation, never authorization to publish.
export type CheckStatus = "pass" | "blocked" | "pending" | "unknown";
export type AcceptanceCheck = { id: string; label: string; status: CheckStatus; detail: string };
export type AcceptanceReport = {
  version: 1; mode: "dry-run-only"; jobId: string; checkedAt: string;
  reviewRevision: number; scheduleRevision: number;
  outcome: "simulation-verified" | "action-required";
  actualPublishingAuthorized: false;
  checks: AcceptanceCheck[];
  nextStep: string;
};
export function acceptanceOutcome(checks: AcceptanceCheck[]): AcceptanceReport["outcome"] {
  const required = ["source","object","approval","simulation","destinations"];
  return required.every(id=>checks.filter(c=>c.id===id).length===1&&checks.find(c=>c.id===id)?.status==="pass")?"simulation-verified":"action-required";
}
