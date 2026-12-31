import type { Catalog } from "./marketing-profile";
import type { Ops } from "./ops";
import { count } from "./format";
import { Icon, type IconName } from "./icons";

/** Marketing's front door: each step with where it stands, then the social connections below. */
export function MarketingCommand({ ops, catalog, go }: { ops: Ops; catalog: Catalog | null; go: (path: string) => void }) {
  const briefs = catalog?.kits.filter((k) => k.profile).length;
  const reels = ops.reels === undefined ? "Checking…" : ops.reels === null ? "Couldn't be checked" : `${count(ops.reels.pending)} waiting, ${count(ops.reels.unreviewed)} not reviewed`;
  const steps: Array<[string, string, IconName, string]> = [
    ["/marketing/campaigns", "Campaigns", "marketing", catalog ? `${count(briefs ?? 0)} of ${count(catalog.kits.length)} brand kits have a brief` : "Briefs, research and budget"],
    ["/marketing/studio", "Creative studio", "film", "Hooks, storyboard and media"],
    ["/publishing/approvals", "Approvals", "approve", reels],
    ["/publishing/calendar", "Content calendar", "calendar", "30-day plan"],
    ["/publishing/queue", "Publishing", "send", "Queue and dry runs"],
    ["/analytics/marketing", "Performance", "analytics", "Results you have reported"],
  ];
  return (
    <nav className="launch" aria-label="Marketing steps">
      {steps.map(([to, label, icon, note]) => (
        <button key={to} onClick={() => go(to)}><Icon name={icon} size={20} /><span><b>{label}</b><span className="muted small">{note}</span></span><Icon name="arrow" size={15} /></button>
      ))}
    </nav>
  );
}
