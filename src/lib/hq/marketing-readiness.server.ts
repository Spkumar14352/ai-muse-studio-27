import { enabledChannels } from "../../../hq/src/marketing-publish.ts";
import { workerAvailableFor } from "./dry-run-worker-config.server.ts";

type Env = Record<string, string | undefined>;
export function paidMediaEnabled(env: Env = process.env): boolean {
  return env.HQ_MARKETING_AI_ENABLED === "true" && !!env.FAL_KEY;
}
export function renderEnabled(env: Env = process.env): boolean {
  return env.HQ_MARKETING_RENDER_ENABLED === "true" && env.VIDEO_SERVER_RENDER_ENABLED === "true";
}
export function marketingReadiness(owner: string, env: Env = process.env) {
  return {
    publishingMode: "dry-run" as const,
    livePublishingChannels: enabledChannels(env),
    paidMediaEnabled: paidMediaEnabled(env),
    renderEnabled: renderEnabled(env),
    backgroundDryRunEnabled: workerAvailableFor(owner, env),
  };
}

const MAX_BYTES = 64_000;
const MAX_TEXT = 16_000;
type Parsed = { ok: true; body: Record<string, unknown> } | { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Parsed => ({ ok: false, error, status });
// Cap bytes while reading, even for chunked requests. Preserve the previous
// character limit and allow multibyte Telugu text within that limit.
export async function readMarketingBody(request: Request): Promise<Parsed> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) return bad("Request too large", 413);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return bad("Expected application/json", 415);
  const reader = request.body?.getReader();
  if (!reader) return bad("Invalid JSON");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, raw = "";
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_BYTES) { void reader.cancel().catch(() => undefined); return bad("Request too large", 413); }
      raw += decoder.decode(part.value, { stream: true });
      if (raw.length > MAX_TEXT) { void reader.cancel().catch(() => undefined); return bad("Request too large", 413); }
    }
    raw += decoder.decode();
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Expected a JSON object");
    return { ok: true, body: body as Record<string, unknown> };
  } catch {
    void reader.cancel().catch(() => undefined);
    return bad("Invalid JSON");
  } finally {
    reader.releaseLock();
  }
}
