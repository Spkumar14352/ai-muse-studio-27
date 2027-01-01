// Telegram → CreatorFlow support agent. Telegram signs every call with the
// secret_token we registered (X-Telegram-Bot-Api-Secret-Token).
import { createFileRoute } from "@tanstack/react-router";
import { hashWebhookSecret } from "@/lib/agents/webhook-secret";

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getAgentSettings } = await import("@/lib/agents/core.server");
        const s = await getAgentSettings();
        const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
        const stored = s.telegram_webhook_secret;
        if (!stored || !given) return new Response("unauthorized", { status: 401 });
        const hashed = await hashWebhookSecret(given);
        if (stored !== hashed) {
          // Saved before secrets were hashed: accept it once more and store the hash.
          if (stored.startsWith("sha256:") || stored !== given)
            return new Response("unauthorized", { status: 401 });
          const { admin } = await import("@/lib/agents/core.server");
          const db = await admin();
          await db.from("agent_settings").update({ telegram_webhook_secret: hashed }).eq("id", 1);
        }
        const update = await request.json().catch(() => null);
        if (!update) return new Response("ok");
        try {
          const { handleTelegramUpdate } = await import("@/lib/agents/support.server");
          await handleTelegramUpdate(update);
        } catch (e) {
          // Always 200: a non-200 makes Telegram retry the same message forever.
          console.error("[telegram] update failed", e);
        }
        return new Response("ok");
      },
    },
  },
});
