# HQ portfolio — test evidence (2026-12-23T06:59:58Z)

## SQL (local Postgres 16, migrations applied twice)
PASS anon refused
PASS signed-in non-admin refused
PASS ledger view not readable directly
PASS non-admin sees no costs (RLS)
PASS non-admin cannot add costs
PASS service role (scheduled report) allowed
PASS admin reads costs (RLS)
PASS D1 store gross = 698 + 499 + 499 + 655
PASS D1 add-on revenue split out of the combined payment
PASS D1 one-time product revenue
PASS D1 paid orders counted once per order (items do not double count)
PASS D1 has no refunds (both refunds are dated D2)
PASS fees: known fees summed, status partial (some payments have none)
PASS discounts shown as not tracked, not zero
PASS ad spend entered for the store
PASS ad spend entered for 1 of 2 days: partial
PASS no ad spend entered for CreatorFlowAI: not_entered, not zero
PASS CreatorFlowAI: subscription 1599, duplicate pack payment suppressed
PASS subscription payments counted apart from one-time sales
PASS CreatorFlowAI fees: not tracked
PASS AI usage estimated from credits consumed
PASS registered external business: sale and fee
PASS one duplicate payment suppressed
PASS portfolio total = sum of businesses, no double counting
PASS subscription metrics: 1 active paid plan, free plans excluded
PASS MRR shown as not tracked
PASS no shared costs entered: not_entered, not zero
PASS other costs not entered
PASS D1 gross equals the captured payments in the source tables
PASS 00:10 IST payment belongs to the next IST day
PASS D2 refunds: Kit item refund + full refund without a record
PASS partial refund attributed to the add-on
PASS net can go negative on a refund day
PASS refund date without a record is flagged as estimated
PASS no ad spend entered for D2: not_entered
PASS test view shows only the test order
PASS no CreatorFlowAI test payments
PASS costs not applicable to test data
PASS business filter returns one business
PASS product filter: Kit sold and refunded
PASS subscription block hidden when another business is selected
PASS reversed period refused
PASS unknown env refused
PASS one row per IST day, plain dates
PASS daily series matches the period totals
PASS 2,500 sales paged in 500s: every row once, none repeated
PASS paged ledger sum equals the portfolio total
PASS all fees known on D3: status ok
INFO 5 pages + totals in 1814 ms
PASS two-month portfolio over 2,500+ transactions
INFO portfolio over 2 months: 42 ms
PASS reports and alerts ship switched off
PASS recipient allowlist ships empty
PASS non-admin cannot switch the daily report on (RLS)
PASS non-admin cannot add recipients
PASS signed-in users cannot write deliveries
PASS a non-admin cannot be allowlisted
PASS switching an alert on records alerts_since (no replay of old events)
PASS only the linked owner private chat is a target (group id ignored)
PASS removing the admin role stops financial messages immediately
PASS per-recipient daily/alert switches
PASS a second run while the first is sending gets nothing
PASS a sent report is never sent again (duplicate prevention)
PASS failed delivery is retried (attempt 2)
PASS attempt 3
PASS gives up after 3 attempts
PASS failure recorded, error trimmed
PASS given-up delivery shows as an operational issue
PASS alert events are capped per run (50, oldest first)
PASS no alerts for test or imported payments
PASS failed store + app payments raise payment issues
PASS alert rows carry no customer or link fields
PASS ops issues: one failed live store payment on D1

## Unit tests (vitest, whole repo)
 Test Files  21 passed (21)
      Tests  153 passed (153)

## Type-check and builds
main app: tsc --noEmit OK
main app: npm run build OK
hq: npm run build (tsc + vite) OK

## Totals vs actual production payment records (read-only)
Read-only export of production payment rows (amounts, statuses, dates, ids — no names, emails or phones),
loaded into a local copy with both migrations applied, then `hq_portfolio('2026-07-01','2026-12-23')`:

| Check | Direct SQL on production | hq_portfolio |
|---|---|---|
| ProdX Digital live captured (5 payments) | ₹1,896 | ₹1,896 |
| CreatorFlowAI successful payments (plan ₹1,599 + pack ₹655) | ₹2,254 | ₹2,254 (subscription ₹1,599 · credits ₹655) |
| Test-mode store payments | ₹2,394 (4) | excluded from live; ₹2,394 in test view, ₹398 add-on |
| Payments in both systems | 0 | duplicates_suppressed = 0 |
| Pending/created/failed payments | not revenue | not counted |
| Active paid subscriptions | 1 (creator monthly) | 1 |
