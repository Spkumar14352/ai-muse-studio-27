// HQ consolidated daily report + alerts over the existing CreatorFlow Telegram bot.
// Server-only. Reuses agent_settings (encrypted bot token), telegram_links (/link CODE)
// and the existing 08:10 IST "agents-scheduler" cron. Nothing is sent unless the owner
// switched the report/alert on in HQ AND the recipient is allowlisted, an admin, and
// has linked Telegram in a private chat (see 20261223160000_hq_reports.sql).
//
// Content rules: totals, counts, product names and order numbers only. Never customer
// names, emails, phones, payment ids, download links or tokens.

import { admin, botToken, getAgentSettings, logRun } from "@/lib/agents/core.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type ReportSettings = {
  daily_enabled: boolean;
  send_time: string;
  timezone: string;
  alert_purchase: boolean;
  alert_fulfillment_failed: boolean;
  alert_payment_issue: boolean;
  alerts_since: string | null;
};

type Status = "ok" | "partial" | "not_tracked" | "not_entered" | "estimated" | "not_applicable";
type Money = { paise: number | null; status: Status };
type Biz = {
  id: string;
  name: string;
  kind: string;
  revenue: {
    gross_paise: number;
    refunds_paise: number;
    net_paise: number;
    one_time_paise: number;
    addon_paise: number;
    credits_paise: number;
    subscription_paise: number;
    addon_refunds_paise: number;
    refund_dates: string;
  };
  orders: {
    paid: number;
    with_addon: number;
    main: number;
    subscription_payments: number;
    refunds: number;
  };
  payment_fees: Money;
  discounts: Money;
  advertising: Money;
  ai_usage: Money;
  other_costs: Money;
  net_after_known_costs_paise: number;
  cost_completeness: string;
};
export type Portfolio = {
  period: { from: string; to: string; timezone: string };
  businesses: Biz[];
  shared_costs: { paise: number | null; status: Status };
  totals: {
    gross_paise: number;
    refunds_paise: number;
    net_paise: number;
    paid_orders: number;
    refund_count: number;
    addon_paise: number;
    subscription_paise: number;
  };
  subscriptions: null | {
    active_by_plan: Array<{ plan: string; count: number }>;
    new_in_period: number;
    payment_issues: number;
    revenue_in_period_paise: number;
    mrr: { status: string };
  };
  duplicates_suppressed: number;
};
export type OpsIssues = Record<string, number>;

const IST_OFFSET_MS = 5.5 * 3600e3;

/** YYYY-MM-DD of "now" in Asia/Kolkata, shifted by `days`. */
export function istDate(days = 0, now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS + days * 86400e3).toISOString().slice(0, 10);
}
/** HH:MM now in Asia/Kolkata. */
export function istTime(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(11, 16);
}

// ---------------------------------------------------------------- sanitizing

/** Strip anything secret-looking from an error before it is stored or logged. */
export function sanitizeError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw
    .replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot[redacted]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/g, "[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted-jwt]")
    .replace(/(sk|rzp|whsec)_[A-Za-z0-9_]{8,}/gi, "[redacted]")
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .slice(0, 300);
}

/** Last line of defence: refuse to send text that looks like it carries PII, links or secrets. */
export function assertSafeBody(text: string): void {
  if (
    /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+|pay_[A-Za-z0-9]{6,}|order_[A-Za-z0-9]{6,}|\btoken\b|\+?\d[\d\s-]{9,}\d/i.test(
      text,
    )
  ) {
    throw new Error(
      "report body failed the safety check (looks like it contains a link, email, phone, payment id or token)",
    );
  }
}

// ---------------------------------------------------------------- formatting

export function rupees(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "—";
  const v = paise / 100;
  const sign = v < 0 ? "−" : "";
  return `${sign}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function money(label: string, m: Money): string {
  switch (m.status) {
    case "not_tracked":
      return `${label}: not tracked`;
    case "not_entered":
      return `${label}: not entered`;
    case "not_applicable":
      return `${label}: n/a`;
    case "estimated":
      return `${label}: ≈ ${rupees(m.paise)} (estimate)`;
    case "partial":
      return `${label}: ${rupees(m.paise)} (incomplete)`;
    default:
      return `${label}: ${rupees(m.paise)}`;
  }
}

const ISSUE_LABELS: Record<string, string> = {
  failed_store_payments: "failed store payments",
  failed_fulfillment_items: "items whose delivery failed",
  undelivered_paid_items: "paid items still not delivered",
  failed_delivery_emails: "delivery emails that failed",
  refunds_needing_review: "refunds needing review",
  failed_app_payments: "failed CreatorFlowAI payments",
  webhook_errors: "Razorpay webhook errors",
  subscription_payment_issues: "subscriptions with a payment issue",
  failed_report_deliveries: "report messages that could not be delivered",
};

function prettyDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDailyReport(p: Portfolio, issues: OpsIssues, date: string): string {
  const L: string[] = [`📊 ProdX daily report — ${prettyDate(date)} (IST)`, ""];
  for (const b of p.businesses) {
    const r = b.revenue;
    L.push(`▸ ${b.name}`);
    L.push(
      `Revenue ${rupees(r.gross_paise)} · refunds ${rupees(r.refunds_paise)}${r.refund_dates === "estimated" ? "*" : ""} · net ${rupees(r.net_paise)}`,
    );
    const parts: string[] = [];
    if (b.orders.paid || r.one_time_paise)
      parts.push(`${b.orders.paid} paid order${b.orders.paid === 1 ? "" : "s"}`);
    if (r.addon_paise || b.orders.with_addon)
      parts.push(
        `add-ons ${rupees(r.addon_paise)} (${b.orders.with_addon} order${b.orders.with_addon === 1 ? "" : "s"})`,
      );
    if (r.subscription_paise || b.orders.subscription_payments)
      parts.push(
        `subscriptions ${rupees(r.subscription_paise)} (${b.orders.subscription_payments})`,
      );
    if (r.credits_paise) parts.push(`credit packs ${rupees(r.credits_paise)}`);
    if (b.orders.refunds)
      parts.push(`${b.orders.refunds} refund${b.orders.refunds === 1 ? "" : "s"}`);
    L.push(parts.length ? parts.join(" · ") : "No sales");
    L.push(
      [
        money("Ads", b.advertising),
        money("Fees", b.payment_fees),
        ...(b.ai_usage.status !== "not_applicable" ? [money("AI usage", b.ai_usage)] : []),
      ].join(" · "),
    );
    L.push("");
  }
  const t = p.totals;
  L.push(`▸ Total`);
  L.push(
    `Revenue ${rupees(t.gross_paise)} · refunds ${rupees(t.refunds_paise)} · net ${rupees(t.net_paise)}`,
  );
  L.push(
    `${t.paid_orders} paid orders · add-ons ${rupees(t.addon_paise)} · subscriptions ${rupees(t.subscription_paise)}`,
  );
  const known =
    p.businesses.reduce((s, b) => s + b.net_after_known_costs_paise, 0) -
    (p.shared_costs.paise ?? 0);
  const complete = p.businesses.every((b) => b.cost_completeness === "complete");
  L.push(`After tracked costs: ${rupees(known)}${complete ? "" : " (some costs not tracked yet)"}`);
  if (p.subscriptions) {
    const s = p.subscriptions;
    const active = s.active_by_plan.reduce((n, x) => n + Number(x.count), 0);
    L.push(
      `Subscriptions: ${active} active paid · ${s.new_in_period} new${s.payment_issues ? ` · ${s.payment_issues} with payment issues` : ""}`,
    );
  }
  if (p.duplicates_suppressed)
    L.push(
      `(${p.duplicates_suppressed} payment${p.duplicates_suppressed === 1 ? "" : "s"} seen in two systems counted once)`,
    );
  L.push("");
  const open = Object.entries(issues).filter(([, n]) => Number(n) > 0);
  L.push(open.length ? "⚠️ Needs attention" : "✅ No operational issues");
  for (const [k, n] of open) L.push(`• ${n} ${ISSUE_LABELS[k] ?? k.replace(/_/g, " ")}`);
  if (p.businesses.some((b) => b.revenue.refund_dates === "estimated"))
    L.push("", "* refund date estimated from the last update");
  L.push("", "Live payments only. Details in HQ.");
  return L.join("\n");
}

type AlertEvent = {
  alert_type: "purchase" | "fulfillment_failed" | "payment_issue";
  event_id: string;
  occurred_at: string;
  business: string;
  title: string;
  amount_paise: number | null;
  detail: string | null;
};

export function formatAlert(e: AlertEvent): string {
  const icon =
    e.alert_type === "purchase"
      ? "💰 New sale"
      : e.alert_type === "fulfillment_failed"
        ? "📦 Delivery problem"
        : "⚠️ Payment issue";
  const when = new Date(new Date(e.occurred_at).getTime() + IST_OFFSET_MS)
    .toISOString()
    .slice(11, 16);
  return [
    `${icon} — ${e.business}`,
    `${e.title}${e.amount_paise !== null ? ` · ${rupees(e.amount_paise)}` : ""}`,
    ...(e.detail ? [e.detail] : []),
    `${when} IST`,
  ].join("\n");
}

// ---------------------------------------------------------------- data

export async function getReportSettings(db?: Db): Promise<ReportSettings> {
  const a = db ?? (await admin());
  const { data } = await a.from("hq_report_settings").select("*").eq("id", 1).maybeSingle();
  return {
    daily_enabled: Boolean(data?.daily_enabled),
    send_time: String(data?.send_time ?? "08:10").slice(0, 5),
    timezone: data?.timezone ?? "Asia/Kolkata",
    alert_purchase: Boolean(data?.alert_purchase),
    alert_fulfillment_failed: Boolean(data?.alert_fulfillment_failed),
    alert_payment_issue: Boolean(data?.alert_payment_issue),
    alerts_since: data?.alerts_since ?? null,
  };
}

export async function buildDailyReport(
  date?: string,
  db?: Db,
): Promise<{ date: string; text: string; portfolio: Portfolio; issues: OpsIssues }> {
  const a = db ?? (await admin());
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : istDate(-1);
  const [{ data: p, error: e1 }, { data: issues, error: e2 }] = await Promise.all([
    a.rpc("hq_portfolio", { p_from: d, p_to: d, p_env: "live" }),
    a.rpc("hq_ops_issues", { p_from: d, p_to: d }),
  ]);
  if (e1 || e2) throw new Error(sanitizeError((e1 ?? e2).message));
  const text = formatDailyReport(p as Portfolio, (issues ?? {}) as OpsIssues, d);
  assertSafeBody(text);
  return { date: d, text, portfolio: p as Portfolio, issues: (issues ?? {}) as OpsIssues };
}

// ---------------------------------------------------------------- delivery

type SendResult =
  { ok: true; messageId: number } | { ok: false; error: string; retryable: boolean };

/** Send to a private chat, with up to 3 tries for rate limits / server errors. */
export async function sendPrivate(
  token: string,
  chatId: number,
  text: string,
  fetchImpl: typeof fetch = fetch,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
): Promise<SendResult> {
  if (!(chatId > 0)) return { ok: false, error: "not a private chat", retryable: false };
  let last: SendResult = { ok: false, error: "not sent", retryable: true };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: text.slice(0, 4000),
          link_preview_options: { is_disabled: true },
          protect_content: true,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: { message_id: number; chat?: { type?: string } };
        description?: string;
        parameters?: { retry_after?: number };
      };
      if (j.ok && j.result) {
        if (j.result.chat?.type && j.result.chat.type !== "private")
          return { ok: false, error: "chat is not private", retryable: false };
        return { ok: true, messageId: j.result.message_id };
      }
      const retryable = res.status === 429 || res.status >= 500;
      last = {
        ok: false,
        error: sanitizeError(`Telegram ${res.status}: ${j.description ?? ""}`),
        retryable,
      };
      if (!retryable) return last;
      await sleep(Math.min(30, j.parameters?.retry_after ?? attempt * 2) * 1000);
    } catch (e) {
      last = { ok: false, error: sanitizeError(e), retryable: true };
      await sleep(attempt * 2000);
    }
  }
  return last;
}

export type DeliveryOutcome = {
  user: string;
  status: "sent" | "failed" | "duplicate";
  error?: string;
};

async function deliver(
  db: Db,
  token: string,
  p: {
    key: string;
    kind: "daily" | "alert" | "test";
    alertType?: string | null;
    date?: string | null;
    userId: string;
    chatId: number;
    body: string;
    trigger: string;
  },
  send: typeof sendPrivate = sendPrivate,
): Promise<DeliveryOutcome> {
  assertSafeBody(p.body);
  const { data: rows, error } = await db.rpc("hq_claim_delivery", {
    p_key: p.key,
    p_kind: p.kind,
    p_alert_type: p.alertType ?? null,
    p_report_date: p.date ?? null,
    p_user: p.userId,
    p_body: p.body,
    p_trigger: p.trigger,
  });
  if (error) return { user: p.userId, status: "failed", error: sanitizeError(error.message) };
  const row = (rows ?? [])[0];
  if (!row) return { user: p.userId, status: "duplicate" };
  const r = await send(token, p.chatId, p.body);
  await db.rpc("hq_finish_delivery", {
    p_id: row.id,
    p_ok: r.ok,
    p_message_id: r.ok ? r.messageId : null,
    p_error: r.ok ? null : r.error,
  });
  return r.ok
    ? { user: p.userId, status: "sent" }
    : { user: p.userId, status: "failed", error: r.error };
}

async function targets(
  db: Db,
  kind: "daily" | "alert",
): Promise<Array<{ user_id: string; chat_id: number }>> {
  const { data, error } = await db.rpc("hq_report_targets", { p_kind: kind });
  if (error) throw new Error(sanitizeError(error.message));
  return ((data ?? []) as Array<{ user_id: string; chat_id: number | string }>).map((t) => ({
    user_id: t.user_id,
    chat_id: Number(t.chat_id),
  }));
}

async function monitorFailures(db: Db, what: string, outcomes: DeliveryOutcome[]): Promise<void> {
  const failed = outcomes.filter((o) => o.status === "failed");
  if (!failed.length) return;
  // Failure monitoring: shows up in Agent HQ's task list and in HQ > Reports (status column).
  await db
    .from("agent_tasks")
    .insert({
      agent: "ops",
      kind: "alert",
      status: "todo",
      priority: 1,
      source: "schedule",
      title: `HQ ${what}: ${failed.length} Telegram message(s) not delivered`,
      body: failed
        .map((f) => f.error ?? "unknown error")
        .join("\n")
        .slice(0, 1000),
    })
    .then(
      () => undefined,
      () => undefined,
    );
}

/** The consolidated daily report. trigger "schedule" respects the on/off switch and send time; "manual" is the owner's button. */
export async function runPortfolioReport(
  opts: { trigger?: "schedule" | "manual"; date?: string; now?: number } = {},
): Promise<Record<string, unknown>> {
  const trigger = opts.trigger ?? "schedule";
  const db = await admin();
  const s = await getReportSettings(db);
  if (trigger === "schedule") {
    if (!s.daily_enabled) return { skipped: "daily report is off" };
    if (istTime(opts.now) < s.send_time) return { skipped: `before ${s.send_time} IST` };
  }
  const recips = await targets(db, "daily");
  if (!recips.length) return { skipped: "no linked, allowlisted owner recipients" };
  const token = await botToken(await getAgentSettings(db));
  if (!token) return { skipped: "Telegram bot not configured" };
  const report = await buildDailyReport(opts.date, db);
  const outcomes: DeliveryOutcome[] = [];
  for (const r of recips) {
    outcomes.push(
      await deliver(db, token, {
        key: `daily:${report.date}:${r.user_id}`,
        kind: "daily",
        date: report.date,
        userId: r.user_id,
        chatId: r.chat_id,
        body: report.text,
        trigger,
      }),
    );
  }
  const sent = outcomes.filter((o) => o.status === "sent").length;
  const failed = outcomes.filter((o) => o.status === "failed").length;
  if (sent || failed) {
    await logRun(
      {
        agent: "hq_report",
        trigger,
        ok: failed === 0,
        summary: `Daily report ${report.date}: ${sent} sent, ${failed} failed`,
        output: { date: report.date, sent, failed, duplicates: outcomes.length - sent - failed },
      },
      db,
    );
  }
  await monitorFailures(db, `daily report ${report.date}`, outcomes);
  return { date: report.date, sent, failed, duplicates: outcomes.length - sent - failed };
}

/** Purchase / failed fulfillment / payment issue alerts. Runs from the optional 5-minute cron. */
export async function runHqAlerts(trigger = "schedule"): Promise<Record<string, unknown>> {
  const db = await admin();
  const s = await getReportSettings(db);
  const on = new Set<string>([
    ...(s.alert_purchase ? ["purchase"] : []),
    ...(s.alert_fulfillment_failed ? ["fulfillment_failed"] : []),
    ...(s.alert_payment_issue ? ["payment_issue"] : []),
  ]);
  if (!on.size || !s.alerts_since) return { skipped: "alerts are off" };
  const recips = await targets(db, "alert");
  if (!recips.length) return { skipped: "no linked, allowlisted owner recipients" };
  const token = await botToken(await getAgentSettings(db));
  if (!token) return { skipped: "Telegram bot not configured" };
  // Look back at most 1 day; idempotency keys stop repeats, alerts_since stops replays of old events.
  const since = new Date(
    Math.max(new Date(s.alerts_since).getTime(), Date.now() - 86400e3),
  ).toISOString();
  const { data, error } = await db.rpc("hq_alert_events", { p_since: since, p_limit: 50 });
  if (error) throw new Error(sanitizeError(error.message));
  const events = ((data ?? []) as AlertEvent[]).filter((e) => on.has(e.alert_type));
  const outcomes: DeliveryOutcome[] = [];
  for (const e of events.slice(0, 20)) {
    const body = formatAlert(e);
    for (const r of recips) {
      outcomes.push(
        await deliver(db, token, {
          key: `alert:${e.event_id}:${r.user_id}`,
          kind: "alert",
          alertType: e.alert_type,
          userId: r.user_id,
          chatId: r.chat_id,
          body,
          trigger,
        }),
      );
    }
  }
  const sent = outcomes.filter((o) => o.status === "sent").length;
  const failed = outcomes.filter((o) => o.status === "failed").length;
  if (sent || failed)
    await logRun(
      {
        agent: "hq_alerts",
        trigger,
        ok: failed === 0,
        summary: `Alerts: ${sent} sent, ${failed} failed`,
        output: { sent, failed },
      },
      db,
    );
  await monitorFailures(db, "alerts", outcomes);
  return { events: events.length, sent, failed };
}

/** A harmless test message to the calling admin only (no figures). */
export async function sendTestMessage(
  userId: string,
): Promise<DeliveryOutcome | { status: "not_linked" | "not_configured" }> {
  const db = await admin();
  const { data: link } = await db
    .from("telegram_links")
    .select("telegram_user_id")
    .eq("user_id", userId)
    .gt("telegram_user_id", 0)
    .maybeSingle();
  if (!link) return { status: "not_linked" };
  const token = await botToken(await getAgentSettings(db));
  if (!token) return { status: "not_configured" };
  const body = `✅ ProdX HQ test message\nThis private chat can receive the daily report and alerts.\nNo business figures are included in tests.`;
  return deliver(db, token, {
    key: `test:${userId}:${Date.now()}`,
    kind: "test",
    userId,
    chatId: Number(link.telegram_user_id),
    body,
    trigger: "test",
  });
}

/** Retry one failed delivery from HQ (same idempotency key, so it can't double-send). */
export async function retryDelivery(
  id: string,
): Promise<DeliveryOutcome | { status: "not_found" | "not_retryable" | "not_configured" }> {
  const db = await admin();
  const { data: d } = await db.from("hq_report_deliveries").select("*").eq("id", id).maybeSingle();
  if (!d) return { status: "not_found" };
  if (d.status !== "failed") return { status: "not_retryable" };
  const { data: t } = await db.rpc("hq_report_targets", {
    p_kind: d.kind === "alert" ? "alert" : "daily",
  });
  const target = ((t ?? []) as Array<{ user_id: string; chat_id: number }>).find(
    (x) => x.user_id === d.recipient_user_id,
  );
  if (!target) return { status: "not_retryable" };
  const token = await botToken(await getAgentSettings(db));
  if (!token) return { status: "not_configured" };
  // A failed attempt 3 is final for the cron; an owner retry from HQ gets one more claim.
  if (d.attempts >= 3) await db.from("hq_report_deliveries").update({ attempts: 2 }).eq("id", id);
  return deliver(db, token, {
    key: d.idempotency_key,
    kind: d.kind,
    alertType: d.alert_type,
    date: d.report_date,
    userId: d.recipient_user_id,
    chatId: Number(target.chat_id),
    body: d.body,
    trigger: "retry",
  });
}

export const __test = { deliver };
