# ProdXStore HQ

Owner-only dashboard for CreatorFlow AI **and the ProdXStore store**, deployed
separately from the app at `hq.prodxstore.com`.

- **Sections:** `/` CreatorFlow AI metrics · `/store` ProdXStore store (sales, orders with add-ons,
  delivery tracking, customers, products shown on prodxstore.com, reviews, contact messages,
  newsletter, offer banner; Live/Test switch) · `/portfolio` every ProdX business (server-side
  totals, ledger, costs & ad spend, business registry) · `/reports` daily Telegram report and alerts.
- **Layout:** sidebar on desktop, bottom bar on phones. `/` has three views: Overview, Customers (`?view=customers`),
  System health (`?view=health`). Ctrl/⌘ K opens the command menu. Dark and light themes, saved per device.
- **Needs you:** the action queue on the overview, ranked in `src/needs-you.ts` from numbers `hq_metrics` already returns.
- **Styling:** all colours are tokens at the top of `src/styles.css`. Sky blue is for the brand and primary actions,
  green/amber/red for status, blue/rust for chart series.
- **All revenue** strip at the top comes from `hq_portfolio` (server-side, de-duplicated, live only).
- Telegram actions call the CreatorFlow server (`VITE_CF_API_URL`, default
  `https://creatorflowai.prodxstore.com`) at `/api/hq/reports`; the bot token stays there.
  See `docs/hq-portfolio/README.md`.
- Store data lives in the `pxs_*` tables (admin-only via RLS); checkout runs at
  `pay.prodxstore.com` through the `pxs-checkout` and `pxs-razorpay-webhook` edge functions
  (`supabase/functions/`).

- **No secrets here.** It signs in with Google through the same Supabase
  project and calls one database function, `hq_metrics(p_days)`, which refuses
  anyone who isn't an admin. `.env` only holds the public URL and
  publishable key.
- **Data:** payments, subscriptions, credit_ledger, profiles, Razorpay webhook
  log, support chats, agent runs, plus `signup_attribution` and funnel events
  that the main app records.
- Refreshes every 5 minutes and when the tab is reopened. Installable on a phone
  (Add to Home Screen).

## Deploy (Vercel)
1. New Project → import this repo → **Root Directory: `hq`** → Framework: Vite.
2. Domains → add `hq.prodxstore.com`, then create the DNS record Vercel shows
   (CNAME `hq` → `cname.vercel-dns.com`).
3. Supabase → Authentication → URL Configuration → Redirect URLs → add
   `https://hq.prodxstore.com/**`.

## Develop
```
cd hq && npm install && npm run dev
```
