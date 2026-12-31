// The owner's action queue: what in the current numbers needs a person, most costly first. Pure, no AI cost.
import type { Metrics } from "./types";
import { ago, count, featureName, rupees } from "./format.ts";

export type View = "overview" | "customers" | "health";
export type Need = { id: string; tone: "bad" | "warn" | "good"; title: string; detail: string; view: View };

const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

export function needsYou(m: Metrics): Need[] {
  const out: Need[] = [];
  const p = m.payments_health;
  if (p.webhook_errors > 0) {
    const e = p.webhook_recent_errors[0];
    out.push({ id: "webhooks", tone: "bad", view: "health", title: `Razorpay rejected ${plural(p.webhook_errors, "webhook")}`,
      detail: `${e?.error ? `Latest error: ${e.error}. ` : ""}Renewals and late payments may not be credited.` });
  }
  const failing = m.churn_risk.filter((c) => c.reason === "payment problem").length;
  if (failing) out.push({ id: "renewals", tone: "bad", view: "customers", title: `${plural(failing, "renewal")} with a payment problem`, detail: "Contact them before the plan lapses." });
  if (m.support.waiting_now > 0) out.push({ id: "support", tone: "warn", view: "health", title: `${plural(m.support.waiting_now, "support reply", "support replies")} to approve`, detail: "Waiting in Agent HQ." });
  if (p.stuck.length) out.push({ id: "checkouts", tone: "warn", view: "customers", title: `${rupees(p.stuck.reduce((s, x) => s + x.inr, 0))} left at checkout`,
    detail: `${plural(p.stuck.length, "person", "people")} opened Razorpay and didn't pay.` });
  const err = m.failure_errors[0];
  if (err && err.c >= 3) out.push({ id: "failures", tone: "warn", view: "health", title: `${featureName(err.action)} failed ${count(err.c)} times`, detail: `Last ${ago(err.last_at)}: ${err.error}.` });
  const other = m.churn_risk.length - failing;
  if (other > 0) out.push({ id: "churn", tone: "warn", view: "customers", title: `${plural(other, "subscription")} may not renew`, detail: "Auto-renew is off or the renewal is within 7 days." });
  if (m.hot_leads.length) out.push({ id: "leads", tone: "good", view: "customers", title: `${plural(m.hot_leads.length, "active user")} low on credits`, detail: "Good time to send an offer." });
  return out;
}
