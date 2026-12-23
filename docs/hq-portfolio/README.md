# ProdX HQ — portfolio dashboard and daily Telegram report

HQ (`hq.prodxstore.com`, the `hq/` app) becomes the dashboard for every ProdX business.
The existing CreatorFlow AI (`/`) and Store (`/store`) sections stay as they were and gain
two new sections: **Portfolio** (`/portfolio`) and **Reports** (`/reports`).

Nothing here is live until the steps below are approved and run. Everything new ships **off**.

## What changed

### Phase 1 — unified HQ
- **Business registry** `hq_businesses` (seeded: ProdX Digital, CreatorFlowAI) and revenue sources
  `hq_revenue_sources`. New businesses added in HQ › Portfolio › Businesses show up in filters,
  totals and the Telegram report at once. Store products can be moved to another business
  (`hq_product_business`).
- **One de-duplicated ledger** (`hq_ledger` view, service role only) over store payments
  (`pxs_transactions`, split per item when an order has an add-on), refunds (`pxs_refunds`, item
  refunds go to the add-on), store payment fees, CreatorFlowAI payments (`payments`: subscriptions vs
  credit packs) and future external sales (`hq_external_transactions`). A payment id seen in two
  systems is counted once (lowest-priority source wins).
- **Server-side aggregation**: `hq_portfolio(from, to, env, business, product)`, `hq_daily(...)`,
  `hq_ledger_page(...)` (keyset pagination, 500 rows max per page). Admin-only (`has_role admin`)
  or service role. Calendar days are Asia/Kolkata.
- **Live and test never mix**: every function takes `p_env` (`live` default); the Store section
  has a Live/Test switch.
- **Missing data is labelled, never ₹0**: discounts `not_tracked`; ad spend `not_entered` or
  `partial` (days entered vs days in the period; enter ₹0 to confirm no spend); CreatorFlowAI
  payment fees `not_tracked`; store fees `partial` when some payments have none; AI usage
  `estimated` (credits × provider cost + agent runs); MRR `not_tracked`; refunds with no refund
  record carry an estimated date.
- **Costs** (`hq_costs`): ad spend, software, fees, actual AI bills, other — per business or shared.
- **Subscriptions** shown separately from one-time sales (active paid plans, new, payment issues).
- **Store section** now has what Admin-prodxstore added: order items with add-on badge, per-item
  fulfillment, item/full refunds, email status incl. partial, a Delivery tab (failed emails,
  undelivered items, downloads, link expiry) and a Customers tab. Lists load in pages of 1,000
  (no 2,000-row cut-off) and render 100 rows at a time.
- The **All revenue** strip now comes from `hq_portfolio` (server-side, de-duplicated, live only)
  instead of adding two client-side sums.

### Phase 2 — Telegram report and alerts (reuses the existing bot and scheduler)
- Audit: one bot (`agent_settings`, token encrypted), links via `/link CODE` (`telegram_links`),
  daily pg_cron `agents-scheduler` at 02:40 UTC = 08:10 IST → `runDailyAgents()`.
  `runOpsReport()` used a rolling 24 h, CreatorFlow only, and DMs revenue to **every** linked admin.
- New: `runPortfolioReport()` in `src/lib/hq/reports.server.ts`, called from `runDailyAgents()`:
  previous IST calendar day, every registered business — revenue, paid orders, refunds, add-ons,
  subscriptions, ad spend, fees, AI usage, after-cost total and operational issues
  (`hq_ops_issues`).
- **Only explicitly allowlisted owners** (`hq_report_recipients`) who are *also* admins *and* have
  linked Telegram receive it, in a **private chat** (positive user id; the API reply is checked to
  be `private`; `protect_content` on). When the consolidated report is on, `runOpsReport` stops
  sending the payments line to all admins.
- **Alerts** (purchase, failed fulfillment, payment issues) via `hq_alert_events`; each event once;
  switching an alert on never replays older events (`alerts_since`).
- **Idempotent delivery**: `hq_claim_delivery` (unique `idempotency_key` such as
  `daily:2026-12-22:<user>`), 3 attempts across runs plus 3 quick retries per run for 429/5xx,
  `hq_finish_delivery`; failures after 3 attempts become an Agent HQ task and show as an
  operational issue. Errors are sanitized (bot token, JWTs, keys, URLs, emails removed).
- **Content guard**: every message passes `assertSafeBody` (no links, emails, phones, payment ids,
  tokens) before it is claimed. Only product names, amounts and order numbers are sent.
- **HQ › Reports**: on/off, send time, alert toggles, recipients, "Link my Telegram", preview,
  test message (no figures, to yourself only), send now, delivery history with retry, ops issues.
- Server API `POST /api/hq/reports` (main app): bearer token + `has_role admin`, CORS for
  `hq.prodxstore.com`, throttled. The bot token never leaves the server.

## Migrations (in order)

| File | What | Safe to run twice | Effect when applied |
|---|---|---|---|
| `20261223150000_hq_portfolio.sql` | registry, costs, external sales, ledger view, `hq_portfolio` / `hq_daily` / `hq_ledger_page`, 2 indexes | yes | none on existing tables (adds 2 indexes) |
| `20261223160000_hq_reports.sql` | report settings (all off), recipients (empty), deliveries, claim/finish, targets, ops issues, alert events | yes | nothing is sent |
| `20261223170000_hq_alerts_cron.sql` | **optional** 5-minute `hq-alerts` pg_cron job | yes | only after the owner approves alerts; the job exits without a call while everything is off |

All are additive: no existing table, row, policy or function is changed or dropped.

## Deployment sequence (each step needs owner approval)
1. Merge this PR (code only — nothing switches on).
2. Apply `20261223150000_hq_portfolio.sql`, then `20261223160000_hq_reports.sql` to production.
   Check: `select hq_portfolio(current_date - 30, current_date)` as an admin in HQ, or open
   HQ › Portfolio and compare with the Store tab.
3. Deploy the main app (Vercel, creatorflowai.prodxstore.com) — adds `/api/hq/reports` and the
   report hook. Still nothing is sent: the report is off and there are no recipients.
4. Deploy HQ (`creatorflow-hq` project, root `hq`). Optional env `VITE_CF_API_URL`
   (default `https://creatorflowai.prodxstore.com`).
5. In HQ › Reports: add yourself, "Link my Telegram" (send `/link CODE` to the bot in a private
   chat), "Send me a test message", "Preview" yesterday.
6. When you are happy: tick **Send the daily report** → first report at the next 08:10 IST.
7. Alerts (optional): apply `20261223170000_hq_alerts_cron.sql`, then tick the alert types.

## Rollback
- **Stop messages instantly** (no deploy): HQ › Reports → untick the daily report and alerts, or
  `update hq_report_settings set daily_enabled=false, alert_purchase=false, alert_fulfillment_failed=false, alert_payment_issue=false;`
- Alerts job: `select cron.unschedule('hq-alerts');`
- Code: revert the merge commit / redeploy the previous Vercel deployment of each project
  (main app and `creatorflow-hq`). The daily job keeps working; with the code reverted
  `runDailyAgents` no longer calls the portfolio report.
- Database (only if needed; additive, nothing else depends on it):
  ```sql
  drop function if exists public.trigger_hq_alerts();
  drop function if exists public.hq_alert_events(timestamptz, integer), public.hq_ops_issues(date, date),
    public.hq_finish_delivery(uuid, boolean, bigint, text), public.hq_claim_delivery(text, text, text, date, uuid, text, text),
    public.hq_report_admin_candidates(), public.hq_report_recipient_status(), public.hq_report_targets(text),
    public.hq_report_settings_touch();
  drop table if exists public.hq_report_deliveries, public.hq_report_recipients, public.hq_report_settings;
  drop function if exists public.hq_daily(date, date, text, text), public.hq_ledger_page(date, date, text, text, text, text, integer, timestamptz, text),
    public.hq_portfolio(date, date, text, text, text), public.hq_assert_access();
  drop view if exists public.hq_ledger;
  drop table if exists public.hq_costs, public.hq_external_transactions, public.hq_product_business, public.hq_revenue_sources, public.hq_businesses;
  ```
  Dropping `hq_costs` deletes entered ad spend — export it first.

## How it was tested
See [TEST_EVIDENCE.md](TEST_EVIDENCE.md).
- `supabase/tests/hq_portfolio.sql` (+ `hq_reports.sql`): 71 asserts on a local Postgres built from
  the store baseline + store migrations + CreatorFlow stand-in tables (`supabase/tests/local/hq_stub.sql`):
  roles/RLS (anon, signed-in non-admin, admin, service role), totals vs source tables, add-on split,
  item and full refunds, legacy refunds without a record, test exclusion, IST midnight boundaries
  (23:50 vs 00:10 IST), duplicate payment suppression, filters, 2,500 transactions paged in 500s
  (each row once, sum = total), recipient allowlist, private-chat targeting, idempotent claims,
  retries, alert events without customer fields.
- `src/lib/__tests__/hq-reports.test.ts`: 13 tests — report text, PII/link/token guard,
  error sanitizing, IST date boundaries, 429/5xx retries, no retry on 403, private chats only,
  duplicate-run prevention.
- Totals checked against a read-only copy of production payment rows (no customer fields).
- Screenshots: the real HQ app against the local database with demo data (`screenshots/`).
  Telegram was not called; no message was sent.

Run locally:
```bash
psql "$LOCAL_DB_URL" -v with_reports=1 -f supabase/tests/hq_portfolio.sql   # local/branch DB only
npx vitest run src/lib/__tests__/hq-reports.test.ts
```

## Known limits
- Discounts and MRR are not recorded anywhere yet (shown as "not tracked").
- CreatorFlowAI payments have no Razorpay fee; fees there are "not tracked".
- Ad spend is entered by hand (Meta API import can write into `hq_costs` later with `source`/`external_ref`).
- `hq_ledger` is a view computed per call: fine at current volume (2,500 transactions:
  5 pages + totals ≈ 1.8 s locally, a 2-month portfolio ≈ 45 ms); materialize it if volume grows
  past tens of thousands of payments.
- "Send at" other than 08:10 only takes effect once the 5-minute job is scheduled.
