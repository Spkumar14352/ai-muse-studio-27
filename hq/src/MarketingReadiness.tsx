import type { Channel } from "./campaign-intelligence";
import { channelLabels } from "./marketing-operation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";

type Readiness = {
  publishingMode: "dry-run";
  livePublishingChannels?:Channel[];
  paidMediaEnabled: boolean;
  renderEnabled: boolean;
  backgroundDryRunEnabled: boolean;
};
type Api = <T>(body: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;

export function MarketingReadiness({ api }: { api: Api }) {
  const [status, setStatus] = useState<Readiness | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    setError("");
    void api<Readiness>({ action: "readiness" }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not check readiness"); });
    return () => controller.abort();
  }, [api, retry]);
  return <section className="card">
    <header><div><h2><Icon name="gauge" size={16} />Pilot readiness</h2><p className="muted small">HQ marketing · configuration only, not a live health check.</p></div>
      <button onClick={() => setRetry(n => n + 1)}><Icon name="refresh" size={15} />Refresh</button></header>
    {error && <p className="alert" role="alert">{error}. Configuration is unknown; do not assume availability.</p>}
    {!error && !status && <p role="status">Checking configuration…</p>}
    {status && <ul style={{ display: "grid", gap: 8 }}>
      <li><b>Publishing:</b> Dry-run queue is simulation-only. Controlled publisher: {status.livePublishingChannels===undefined?"unknown (older API)":status.livePublishingChannels.length?status.livePublishingChannels.map(c=>channelLabels[c]).join(", ")+" enabled, separate manual authorization required":"disabled"}.</li>
      <li><b>Paid AI media:</b> {status.paidMediaEnabled ? "Enabled — explicit quote confirmation still required; use uploads for the free pilot." : "Disabled or not configured — use uploads for the free pilot."}</li>
      <li><b>Render:</b> {status.renderEnabled ? "Enabled in configuration; worker availability unverified." : "Disabled in configuration."}</li>
      <li><b>Background dry run:</b> {status.backgroundDryRunEnabled ? "Enabled for this owner; scheduler delivery unverified." : "Not enabled for this owner; use manual dry runs."}</li>
    </ul>}
    <details><summary>Before a pilot</summary>
      <ol>
        <li>Verify product release status, claims and destination.</li>
        <li>Use owned or licensed media; review the exported reel, audio, captions and CTA.</li>
        <li>Approve the current render, then schedule and run a dry run.</li>
        <li>Check the simulation outcome; verify external metrics remain unreported. Live posting is separate and requires explicit authorization.</li>
      </ol>
    </details>
  </section>;
}
