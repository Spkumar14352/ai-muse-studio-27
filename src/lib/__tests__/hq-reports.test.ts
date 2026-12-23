import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/agents/core.server", () => ({
  admin: vi.fn(),
  botToken: vi.fn(),
  getAgentSettings: vi.fn(),
  logRun: vi.fn(),
}));

import {
  __test,
  assertSafeBody,
  formatAlert,
  formatDailyReport,
  istDate,
  istTime,
  rupees,
  sanitizeError,
  sendPrivate,
  type OpsIssues,
  type Portfolio,
} from "@/lib/hq/reports.server";

const biz = (over: Partial<Portfolio["businesses"][number]> & { id: string; name: string }) => ({
  kind: "digital_products",
  revenue: {
    gross_paise: 0,
    refunds_paise: 0,
    net_paise: 0,
    one_time_paise: 0,
    addon_paise: 0,
    credits_paise: 0,
    subscription_paise: 0,
    addon_refunds_paise: 0,
    refund_dates: "ok",
  },
  orders: { paid: 0, with_addon: 0, main: 0, subscription_payments: 0, refunds: 0 },
  payment_fees: { paise: 0, status: "ok" as const },
  discounts: { paise: null, status: "not_tracked" as const },
  advertising: { paise: null, status: "not_entered" as const },
  ai_usage: { paise: null, status: "not_applicable" as const },
  other_costs: { paise: null, status: "not_entered" as const },
  net_after_known_costs_paise: 0,
  cost_completeness: "partial",
  ...over,
});

const portfolio: Portfolio = {
  period: { from: "2026-12-22", to: "2026-12-22", timezone: "Asia/Kolkata" },
  businesses: [
    biz({
      id: "prodx-digital",
      name: "ProdX Digital",
      revenue: {
        gross_paise: 118700,
        refunds_paise: 19900,
        net_paise: 98800,
        one_time_paise: 99800,
        addon_paise: 19900,
        credits_paise: 0,
        subscription_paise: 0,
        addon_refunds_paise: 19900,
        refund_dates: "ok",
      },
      orders: { paid: 2, with_addon: 1, main: 2, subscription_payments: 0, refunds: 1 },
      payment_fees: { paise: 2828, status: "ok" },
      advertising: { paise: 50000, status: "ok" },
      net_after_known_costs_paise: 45972,
    }),
    biz({
      id: "creatorflow",
      name: "CreatorFlowAI",
      kind: "saas",
      revenue: {
        gross_paise: 159900,
        refunds_paise: 0,
        net_paise: 159900,
        one_time_paise: 0,
        addon_paise: 0,
        credits_paise: 0,
        subscription_paise: 159900,
        addon_refunds_paise: 0,
        refund_dates: "ok",
      },
      orders: { paid: 0, with_addon: 0, main: 0, subscription_payments: 1, refunds: 0 },
      payment_fees: { paise: 0, status: "not_tracked" },
      ai_usage: { paise: 4590, status: "estimated" },
      net_after_known_costs_paise: 155310,
    }),
  ],
  shared_costs: { paise: null, status: "not_entered" },
  totals: {
    gross_paise: 278600,
    refunds_paise: 19900,
    net_paise: 258700,
    paid_orders: 2,
    refund_count: 1,
    addon_paise: 19900,
    subscription_paise: 159900,
  },
  subscriptions: {
    active_by_plan: [{ plan: "creator monthly", count: 1 }],
    new_in_period: 1,
    payment_issues: 0,
    revenue_in_period_paise: 159900,
    mrr: { status: "not_tracked" },
  },
  duplicates_suppressed: 1,
};

describe("daily report text", () => {
  const issues: OpsIssues = {
    failed_store_payments: 1,
    failed_fulfillment_items: 0,
    webhook_errors: 0,
  };
  const text = formatDailyReport(portfolio, issues, "2026-12-22");

  it("covers every business, add-ons, subscriptions, refunds, costs and issues", () => {
    expect(text).toContain("ProdX daily report — Tue, 22 Dec");
    expect(text).toContain("▸ ProdX Digital");
    expect(text).toContain("Revenue ₹1,187 · refunds ₹199 · net ₹988");
    expect(text).toContain("add-ons ₹199 (1 order)");
    expect(text).toContain("▸ CreatorFlowAI");
    expect(text).toContain("subscriptions ₹1,599 (1)");
    expect(text).toContain("Ads: ₹500");
    expect(text).toContain("Ads: not entered"); // unavailable is said, not shown as ₹0
    expect(text).toContain("Fees: not tracked");
    expect(text).toContain("AI usage: ≈ ₹45.90 (estimate)");
    expect(text).toContain("Revenue ₹2,786 · refunds ₹199 · net ₹2,587");
    expect(text).toContain("Subscriptions: 1 active paid · 1 new");
    expect(text).toContain("counted once");
    expect(text).toContain("• 1 failed store payments");
    expect(text).not.toContain("webhook"); // zero issues are left out
  });

  it("passes the PII / link / token safety check", () => {
    expect(() => assertSafeBody(text)).not.toThrow();
    expect(text.length).toBeLessThan(4000);
  });

  it("says when there is nothing to worry about", () => {
    expect(formatDailyReport(portfolio, { failed_store_payments: 0 }, "2026-12-22")).toContain(
      "✅ No operational issues",
    );
  });
});

describe("safety", () => {
  it("refuses bodies with emails, links, phones, payment ids or tokens", () => {
    for (const bad of [
      "mail a@b.com",
      "see https://x.y/z",
      "call +91 98765 43210",
      "pay_ABC123xyz",
      "download token here",
      "order_NAbc12345",
    ]) {
      expect(() => assertSafeBody(`ok\n${bad}`)).toThrow();
    }
    expect(() => assertSafeBody("Order PXS-1042 · ₹1,23,456")).not.toThrow();
  });

  it("removes bot tokens, JWTs, keys, urls and emails from errors", () => {
    const s = sanitizeError(
      new Error(
        "POST https://api.telegram.org/bot123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawZ/sendMessage failed eyJhbGciOiJI.eyJzdWIiOiIxMjM0.abc rzp_live_abcdef123456 a@b.com",
      ),
    );
    expect(s).not.toMatch(
      /AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawZ|eyJhbGciOiJI|rzp_live_abcdef|a@b\.com|api\.telegram/,
    );
    expect(sanitizeError("x".repeat(1000)).length).toBe(300);
  });
});

describe("IST dates (report day boundaries)", () => {
  it("yesterday is computed in Asia/Kolkata, not UTC", () => {
    // 2026-12-23 08:10 IST = 02:40 UTC -> previous IST day is 22nd
    const at0810 = Date.parse("2026-12-23T02:40:00Z");
    expect(istDate(-1, at0810)).toBe("2026-12-22");
    expect(istTime(at0810)).toBe("08:10");
    // 2026-12-22 23:59 UTC is already 23rd 05:29 IST
    expect(istDate(0, Date.parse("2026-12-22T23:59:00Z"))).toBe("2026-12-23");
    // 18:29 UTC is still the same IST day, 18:30 UTC is the next
    expect(istDate(0, Date.parse("2026-12-22T18:29:59Z"))).toBe("2026-12-22");
    expect(istDate(0, Date.parse("2026-12-22T18:30:00Z"))).toBe("2026-12-23");
  });
  it("formats money", () => {
    expect(rupees(49900)).toBe("₹499");
    expect(rupees(1648)).toBe("₹16.48");
    expect(rupees(-20000)).toBe("−₹200");
    expect(rupees(null)).toBe("—");
  });
});

describe("alerts", () => {
  it("purchase alert has product, amount and order number only", () => {
    const t = formatAlert({
      alert_type: "purchase",
      event_id: "pxs:1",
      occurred_at: "2026-12-22T04:30:00Z",
      business: "ProdX Digital",
      title: "AI Business Automation Blueprint",
      amount_paise: 69800,
      detail: "with add-on · PXS-1042",
    });
    expect(t).toBe(
      "💰 New sale — ProdX Digital\nAI Business Automation Blueprint · ₹698\nwith add-on · PXS-1042\n10:00 IST",
    );
    expect(() => assertSafeBody(t)).not.toThrow();
  });
});

describe("Telegram delivery", () => {
  const ok = (id: number, type = "private") =>
    new Response(JSON.stringify({ ok: true, result: { message_id: id, chat: { type } } }));
  const noSleep = async () => {};

  it("retries rate limits and server errors, then succeeds", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            description: "Too Many Requests",
            parameters: { retry_after: 1 },
          }),
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, description: "Bad Gateway" }), { status: 502 }),
      )
      .mockResolvedValueOnce(ok(77));
    const r = await sendPrivate("TOKEN", 111, "hi", f as unknown as typeof fetch, noSleep);
    expect(r).toEqual({ ok: true, messageId: 77 });
    expect(f).toHaveBeenCalledTimes(3);
    const sent = JSON.parse(f.mock.calls[0][1].body);
    expect(sent).toMatchObject({
      chat_id: 111,
      protect_content: true,
      link_preview_options: { is_disabled: true },
    });
  });

  it("does not retry a permanent error and never leaks the token", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ ok: false, description: "Forbidden: bot was blocked by the user" }),
          { status: 403 },
        ),
      );
    const r = await sendPrivate(
      "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawZ",
      111,
      "hi",
      f as unknown as typeof fetch,
      noSleep,
    );
    expect(r.ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain("AAHdq");
  });

  it("only sends to private chats", async () => {
    const f = vi.fn().mockResolvedValue(ok(1, "group"));
    expect((await sendPrivate("T", -1001, "hi", f as unknown as typeof fetch, noSleep)).ok).toBe(
      false,
    );
    expect(f).not.toHaveBeenCalled();
    expect((await sendPrivate("T", 5, "hi", f as unknown as typeof fetch, noSleep)).ok).toBe(false); // API says it's a group
  });

  it("claims before sending, so a duplicate run sends nothing", async () => {
    const claimed = new Set<string>();
    const finished: unknown[] = [];
    const db = {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        if (fn === "hq_claim_delivery") {
          if (claimed.has(String(args.p_key))) return { data: [], error: null };
          claimed.add(String(args.p_key));
          return { data: [{ id: "d1" }], error: null };
        }
        finished.push(args);
        return { data: null, error: null };
      }),
    };
    const send = vi.fn(async () => ({ ok: true as const, messageId: 9 }));
    const p = {
      key: "daily:2026-12-22:u1",
      kind: "daily" as const,
      date: "2026-12-22",
      userId: "u1",
      chatId: 111,
      body: "report",
      trigger: "schedule",
    };
    expect(await __test.deliver(db, "T", p, send)).toEqual({ user: "u1", status: "sent" });
    expect(await __test.deliver(db, "T", p, send)).toEqual({ user: "u1", status: "duplicate" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(finished).toEqual([{ p_id: "d1", p_ok: true, p_message_id: 9, p_error: null }]);
  });

  it("refuses to deliver an unsafe body before claiming", async () => {
    const db = { rpc: vi.fn() };
    await expect(
      __test.deliver(db, "T", {
        key: "k",
        kind: "alert",
        userId: "u",
        chatId: 1,
        body: "buyer a@b.com",
        trigger: "schedule",
      }),
    ).rejects.toThrow();
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
