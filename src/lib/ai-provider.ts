/**
 * Text-AI provider switch. The app was built against Lovable's AI gateway,
 * which only works on Lovable hosting. Every chat-completion call now goes
 * through aiChatFetch(), which picks a provider from the environment:
 *
 *   1. OPENROUTER_API_KEY  → https://openrouter.ai (OpenAI-compatible, same model ids)
 *   2. LOVABLE_API_KEY     → Lovable AI gateway (only when hosted on Lovable)
 *
 * Only reads process.env inside functions, so importing this from a
 * *.functions.ts module is safe for the client bundle.
 */

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const LOVABLE_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

/** Everyday text model: $0.25 / $1.50 per 1M tokens (OpenRouter, checked 2027-01-01). */
const FAST_MODEL = "google/gemini-3.1-flash-lite";
/** Stronger model: $0.75 / $3.75 per 1M tokens, list price $1.50 / $7.50 (checked 2027-01-01). */
const STRONG_MODEL = "google/gemini-3.8-flash";

/**
 * Models swapped before sending:
 *  - Gemini 2.5 was retired, and OpenRouter answers 404 for it.
 *  - GPT-5.5 costs ~$5/$30 per 1M tokens, far above what the 1–2 credits
 *    charged for those actions bring in.
 * Override with AI_MODEL_MAP, e.g. AI_MODEL_MAP='{"openai/gpt-5.5":"openai/gpt-5.5"}'.
 */
const DEFAULT_MODEL_MAP: Record<string, string> = {
  "openai/gpt-5.5": FAST_MODEL,
  "google/gemini-2.5-flash": FAST_MODEL,
  "google/gemini-2.5-flash-lite": FAST_MODEL,
  "google/gemini-2.5-pro": STRONG_MODEL,
};

/** Used once when OpenRouter says a model no longer exists, so a retirement can't stop the app. */
function backupModel(model: string): string {
  return model === FAST_MODEL ? STRONG_MODEL : FAST_MODEL;
}

type ChatPayload = { model?: string; reasoning?: Record<string, unknown> } & Record<string, unknown>;

/**
 * Gemini 3 always thinks, and thinking counts towards max_tokens, which can cut
 * the JSON answer short. Ask for the least thinking unless the caller chose a
 * level. It also has no "0 tokens" setting, which Gemini 2.5 callers used.
 */
function withModel(payload: ChatPayload, model: string): string {
  const asked = payload.reasoning;
  const light = !asked || asked.max_tokens === 0;
  return JSON.stringify({
    ...payload,
    model,
    ...(model.startsWith("google/gemini-3") && light ? { reasoning: { effort: "minimal" } } : {}),
  });
}

function modelMap(): Record<string, string> {
  try {
    const raw = process.env.AI_MODEL_MAP;
    return raw ? { ...DEFAULT_MODEL_MAP, ...(JSON.parse(raw) as Record<string, string>) } : DEFAULT_MODEL_MAP;
  } catch {
    return DEFAULT_MODEL_MAP;
  }
}

type Provider = { name: "openrouter" | "lovable"; url: string; key: string };

function provider(): Provider | null {
  const or = process.env.OPENROUTER_API_KEY;
  if (or) return { name: "openrouter", url: OPENROUTER_URL, key: or };
  const lv = process.env.LOVABLE_API_KEY;
  if (lv) return { name: "lovable", url: LOVABLE_URL, key: lv };
  return null;
}

/** The configured key, or undefined. Call sites use this for their "is AI configured" check. */
export function aiKey(): string | undefined {
  return provider()?.key;
}

export const AI_NOT_CONFIGURED = "AI is not configured: add OPENROUTER_API_KEY in your hosting settings.";

/**
 * Drop-in replacement for fetch("https://ai.gateway.lovable.dev/v1/chat/completions", init).
 * Sets the right URL and Authorization header and maps model ids. If the model is
 * gone it tries one other model; pass `backup: false` where the price was fixed
 * up front (Promo Studio's budget).
 */
export async function aiChatFetch(
  init: RequestInit,
  opts: { backup?: boolean } = {},
): Promise<Response> {
  const p = provider();
  if (!p) throw new Error(AI_NOT_CONFIGURED);

  let payload: ChatPayload | null = null;
  if (typeof init.body === "string") {
    try {
      payload = JSON.parse(init.body) as ChatPayload;
    } catch {
      /* not JSON — send as is */
    }
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${p.key}`);
  headers.set("Content-Type", "application/json");
  if (p.name === "openrouter") {
    headers.set("HTTP-Referer", process.env.APP_URL || "https://creatorflowai.prodxstore.com");
    headers.set("X-Title", "CreatorFlow AI");
  }
  const send = (body: RequestInit["body"]) =>
    fetch(p.url, { ...init, method: init.method ?? "POST", headers, body });

  if (!payload?.model) return send(init.body);
  const model = modelMap()[payload.model] ?? payload.model;
  const res = await send(withModel(payload, model));
  if (res.status !== 404 || p.name !== "openrouter") return res;

  const backup = opts.backup === false ? null : backupModel(model);
  console.error(`[ai] model ${model} is not available (404)${backup ? `, using ${backup}` : ""}`);
  return backup ? send(withModel(payload, backup)) : res;
}
