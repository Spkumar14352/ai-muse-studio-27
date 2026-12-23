// HQ (hq.prodxstore.com) -> Telegram report actions. The bot token never leaves this server.
// Every call needs a signed-in admin (bearer token + has_role admin). Actions:
//   preview    {date?}  -> report text for a day (default: yesterday IST); nothing is sent
//   test       {}       -> a figure-free test message to the caller's own linked private chat
//   send-daily {date?}  -> send the day's report now to the allowlisted recipients (idempotent per day)
//   retry      {id}     -> retry one failed delivery (same idempotency key)
//   link-code  {}       -> a /link code so the caller can link their Telegram (existing flow)
import { createFileRoute } from "@tanstack/react-router";
import { getUserIdFromRequest } from "@/lib/route-auth.server";

const DEFAULT_ORIGINS = [
  "https://hq.prodxstore.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const extra = (process.env.HQ_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra].includes(origin) ? origin : null;
}

function json(request: Request, body: unknown, status = 200): Response {
  const origin = allowedOrigin(request);
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    },
  });
}

// One action per caller every few seconds (test messages: one per 30 s).
const lastCall = new Map<string, number>();
function throttled(key: string, ms: number): boolean {
  const now = Date.now();
  const prev = lastCall.get(key) ?? 0;
  if (now - prev < ms) return true;
  lastCall.set(key, now);
  if (lastCall.size > 500) for (const [k, t] of lastCall) if (now - t > 60_000) lastCall.delete(k);
  return false;
}

export const Route = createFileRoute("/api/hq/reports")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const origin = allowedOrigin(request);
        return new Response(null, {
          status: origin ? 204 : 403,
          headers: origin
            ? {
                "Access-Control-Allow-Origin": origin,
                "Access-Control-Allow-Methods": "POST, OPTIONS",
                "Access-Control-Allow-Headers": "authorization, content-type",
                "Access-Control-Max-Age": "600",
                Vary: "Origin",
              }
            : {},
        });
      },
      POST: async ({ request }) => {
        const userId = await getUserIdFromRequest(request);
        if (!userId) return json(request, { ok: false, error: "Unauthorized" }, 401);
        const core = await import("@/lib/agents/core.server");
        const db = await core.admin();
        const { data: isAdmin } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
        if (isAdmin !== true) return json(request, { ok: false, error: "Forbidden" }, 403);

        const body = (await request.json().catch(() => ({}))) as {
          action?: string;
          date?: string;
          id?: string;
        };
        const hq = await import("@/lib/hq/reports.server");
        if (throttled(`${userId}:${body.action}`, body.action === "test" ? 30_000 : 3_000)) {
          return json(request, { ok: false, error: "Too many requests — wait a few seconds" }, 429);
        }
        const date =
          typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
            ? body.date
            : undefined;
        try {
          switch (body.action) {
            case "preview": {
              const r = await hq.buildDailyReport(date, db);
              return json(request, { ok: true, date: r.date, text: r.text });
            }
            case "test":
              return json(request, { ok: true, result: await hq.sendTestMessage(userId) });
            case "send-daily":
              return json(request, {
                ok: true,
                result: await hq.runPortfolioReport({ trigger: "manual", date }),
              });
            case "retry":
              if (!body.id || !/^[0-9a-f-]{36}$/i.test(body.id))
                return json(request, { ok: false, error: "id required" }, 400);
              return json(request, { ok: true, result: await hq.retryDelivery(body.id) });
            case "link-code": {
              const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
              const code = Array.from(
                crypto.getRandomValues(new Uint8Array(8)),
                (b) => alphabet[b % alphabet.length],
              ).join("");
              await db.from("telegram_link_codes").delete().eq("user_id", userId);
              const { error } = await db
                .from("telegram_link_codes")
                .insert({ code, user_id: userId });
              if (error) throw new Error(error.message);
              const s = await core.getAgentSettings(db);
              return json(request, { ok: true, code, botUsername: s.telegram_bot_username });
            }
            default:
              return json(request, { ok: false, error: "Unknown action" }, 400);
          }
        } catch (e) {
          return json(request, { ok: false, error: hq.sanitizeError(e) }, 500);
        }
      },
    },
  },
});
