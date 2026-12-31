import { useEffect, useState } from "react";

type Readiness = {
  publishingMode: "dry-run";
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
    <header><div><h2>Pilot readiness</h2><p className="muted small">HQ marketing · configuration only, not a live health check.</p></div>
      <button onClick={() => setRetry(n => n + 1)}>Refresh</button></header>
    {error && <p className="alert" role="alert">{error}. Configuration is unknown; do not assume availability.</p>}
    {!error && !status && <p role="status">Checking configuration…</p>}
    {status && <ul style={{ display: "grid", gap: 8 }}>
      <li><b>Publishing:</b> Dry run only — no social posts sent by HQ.</li>
      <li><b>Paid AI media:</b> {status.paidMediaEnabled ? "Enabled — explicit quote confirmation still required; use uploads for the free pilot." : "Disabled or not configured — use uploads for the free pilot."}</li>
      <li><b>Render:</b> {status.renderEnabled ? "Enabled in configuration; worker availability unverified." : "Disabled in configuration."}</li>
      <li><b>Background dry run:</b> {status.backgroundDryRunEnabled ? "Enabled for this owner; scheduler delivery unverified." : "Not enabled for this owner; use manual dry runs."}</li>
    </ul>}
    <details><summary>Before a pilot</summary>
      <ol>
        <li>Verify product release status, claims and destination.</li>
        <li>Use owned or licensed media; review the exported reel, audio, captions and CTA.</li>
        <li>Approve the current render, then schedule and run a dry run.</li>
        <li>Check the simulation outcome; verify external metrics remain unreported. Real posting is outside this pilot.</li>
      </ol>
    </details>
  </section>;
}
