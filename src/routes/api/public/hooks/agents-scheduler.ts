// Daily cron (pg_cron "agents-scheduler", 08:10 IST): QA health check, ops, HQ portfolio report
// numbers, and on Mondays the product manager's weekly plan. Same secret as
// the publishing worker.
import { createFileRoute } from "@tanstack/react-router";

async function authorized(request: Request): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const given = request.headers.get("x-cron-secret") ?? "";
  if (!given) return false;
  const envSecret = process.env.PUBLISH_CRON_SECRET;
  if (envSecret && envSecret.length >= 16 && given === envSecret) return true;
  const { data, error } = await supabaseAdmin.rpc("verify_publish_cron_secret" as never, { _secret: given } as never);
  return !error && data === true;
}

export const Route = createFileRoute("/api/public/hooks/agents-scheduler")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await authorized(request))) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
        try {
          const body = (await request.json().catch(() => ({}))) as { job?: string };
          if (body.job === "hq-alerts") {
            // Optional 5-minute job (20261223170000_hq_alerts_cron.sql): alerts, plus the daily report
            // if it is due and not yet delivered (idempotent), plus retries of failed daily messages.
            const hq = await import("@/lib/hq/reports.server");
            const alerts = await hq.runHqAlerts().catch((e) => ({ error: hq.sanitizeError(e) }));
            const daily = await hq.runPortfolioReport({ trigger: "schedule" }).catch((e) => ({ error: hq.sanitizeError(e) }));
            return Response.json({ ok: true, alerts, daily });
          }
          const { runDailyAgents } = await import("@/lib/agents/scheduled.server");
          return Response.json({ ok: true, ...(await runDailyAgents()) });
        } catch (e) {
          return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
      },
    },
  },
});
