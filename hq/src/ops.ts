// Connection and workflow state used by the overview, sidebar and Integrations. Read-only. Each part loads on
// its own, so one failing service shows as "unknown" instead of blanking the page.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import type { Metrics } from "./types";
import type { Tone } from "./ui";
import type { IconName } from "./icons";
import type { Need } from "./needs-you";

const API = ((import.meta.env.VITE_CF_API_URL as string | undefined) ?? "https://creatorflowai.prodxstore.com").replace(/\/+$/, "");

export async function marketingApi<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in again.");
  const res = await fetch(API + "/api/hq/marketing", {
    method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({})) as T & { ok?: boolean; error?: string };
  if (!res.ok || !result.ok) throw new Error(result.error ?? "Marketing request failed (" + res.status + ")");
  return result;
}

export type Platform = "youtube" | "instagram" | "facebook";
export type Account = { id: string; platform: Platform; label: string; expiresAt: string | null; status: string; missing: string[]; scopeRecorded: boolean };
export type Social = { providers: { platform: Platform; configured: boolean }[]; accounts: Account[] };
export type Readiness = { paidMediaEnabled: boolean; renderEnabled: boolean; backgroundDryRunEnabled: boolean; livePublishingChannels?: string[] };
export type ReportSettings = { daily_enabled: boolean; send_time: string; alert_purchase: boolean; alert_fulfillment_failed: boolean; alert_payment_issue: boolean };
/** undefined = still loading, null = couldn't be read. */
export type Ops = {
  social?: Social | null; readiness?: Readiness | null; reels?: { pending: number; unreviewed: number } | null;
  reports?: ReportSettings | null; recipients?: number | null;
};

export function useOps(): [Ops, () => void] {
  const [ops, setOps] = useState<Ops>({});
  const alive = useRef(true);
  const load = useCallback(() => {
    const put = <K extends keyof Ops>(key: K, job: PromiseLike<Ops[K]>) =>
      void Promise.resolve(job).then((v) => v, () => null).then((v) => { if (alive.current) setOps((o) => ({ ...o, [key]: v })); });
    put("social", marketingApi<Social>({ action: "social-list" }));
    put("readiness", marketingApi<Readiness>({ action: "readiness" }));
    put("reels", marketingApi<{ items: { status: string }[] }>({ action: "approval-list" }).then(({ items }) => ({
      pending: items.filter((i) => i.status === "pending_review").length, unreviewed: items.filter((i) => i.status === "unreviewed").length })));
    put("reports", supabase.from("hq_report_settings").select("*").eq("id", 1).maybeSingle().then(({ data, error }) => (error ? null : data as ReportSettings | null)));
    put("recipients", supabase.rpc("hq_report_recipient_status").then(({ data, error }) => (error ? null
      : ((data ?? []) as Array<{ active: boolean; is_admin: boolean; telegram_linked: boolean }>).filter((r) => r.active && r.is_admin && r.telegram_linked).length)));
  }, []);
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);
  return [ops, load];
}

export type Connection = { id: string; name: string; icon: IconName; tone: Tone; status: string; detail: string; to: string };
const NAMES: Record<Platform, string> = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook" };

export function socialState(p: { platform: Platform; configured: boolean }, accounts: Account[]): { tone: Tone; status: string; detail: string } {
  const mine = accounts.filter((a) => a.platform === p.platform);
  if (!mine.length) return p.configured ? { tone: "warn", status: "Not connected", detail: "Ready to connect" } : { tone: "idle", status: "Not configured", detail: "Needs app details in CreatorFlow admin" };
  const broken = mine.filter((a) => a.status === "reconnect");
  if (broken.length) return { tone: "warn", status: "Reconnect", detail: `${broken.map((a) => a.label).join(", ")}: access can't be renewed` };
  return { tone: "good", status: "Connected", detail: mine.map((a) => a.label).join(", ") };
}

export function connections(m: Metrics | null, ops: Ops, metricsFailed = false): Connection[] {
  const wait = (v: unknown) => (v === undefined ? { tone: "idle" as const, status: "Checking…", detail: "" } : { tone: "idle" as const, status: "Unknown", detail: "Couldn't be checked" });
  const ph = m?.payments_health;
  const out: Connection[] = [{
    id: "razorpay", name: "Razorpay", icon: "card", to: "/system/health",
    ...(!ph ? wait(metricsFailed ? null : undefined) : ph.webhook_errors > 0 ? { tone: "bad" as const, status: "Webhook errors", detail: `${ph.webhook_errors} of ${ph.webhook_total} rejected` }
      : ph.webhook_total ? { tone: "good" as const, status: "Working", detail: `${ph.webhook_total} webhooks accepted` } : { tone: "idle" as const, status: "No activity", detail: "No webhooks in this period" }),
  }, {
    id: "telegram", name: "Telegram reports", icon: "send", to: "/automation/reports",
    ...(!ops.reports || ops.recipients == null ? wait(ops.reports === undefined || ops.recipients === undefined ? undefined : null)
      : !ops.recipients ? { tone: "warn" as const, status: "No recipient", detail: "Link your Telegram to get reports" }
      : ops.reports.daily_enabled ? { tone: "good" as const, status: "On", detail: `Daily at ${ops.reports.send_time.slice(0, 5)} IST` } : { tone: "idle" as const, status: "Off", detail: "Daily report is switched off" }),
  }];
  for (const platform of ["youtube", "instagram", "facebook"] as const) {
    const p = ops.social?.providers.find((x) => x.platform === platform);
    out.push({ id: platform, name: NAMES[platform], icon: platform, to: "/publishing/social", ...(p ? socialState(p, ops.social!.accounts) : wait(ops.social)) });
  }
  out.push({ id: "render", name: "Video rendering", icon: "film", to: "/system/integrations",
    ...(!ops.readiness ? wait(ops.readiness) : ops.readiness.renderEnabled ? { tone: "good" as const, status: "Enabled", detail: "Worker is checked when you render" } : { tone: "idle" as const, status: "Off", detail: "Disabled in configuration" }) });
  return out;
}

/** Marketing items for the "Needs you" queue. */
export function opsNeeds(ops: Ops): Need[] {
  const out: Need[] = [];
  if (ops.reels?.pending) out.push({ id: "reels", tone: "warn", to: "/publishing/approvals", title: `${ops.reels.pending} ${ops.reels.pending === 1 ? "reel" : "reels"} waiting for approval`, detail: "Review before they can be scheduled." });
  const broken = ops.social?.accounts.filter((a) => a.status === "reconnect") ?? [];
  if (broken.length) out.push({ id: "social", tone: "warn", to: "/publishing/social", title: `Reconnect ${broken.map((a) => NAMES[a.platform]).join(", ")}`, detail: "Access can't be renewed automatically." });
  return out;
}
