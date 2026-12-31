# ProdXStore HQ

Owner-only dashboard for CreatorFlow AI **and the ProdXStore store**, deployed
separately from the app at `hq.prodxstore.com`.

- **Modules:** Overview, Commerce, Marketing, Publishing, Analytics, Automation, System. The sidebar, page tabs,
  phone menu, Ctrl/⌘ K menu and URLs all come from `src/nav.ts`. Old links (`/store?tab=…`, `/portfolio`,
  `/reports`, `/marketing`, `/?view=…`) still open the right page.
- **Product selector:** `src/product-scope.ts` says where each product's sales are recorded. A product with no
  source shows "No sales source", never ₹0. Store products are matched by name.
- **Follow-ups:** `src/follow-up.ts` holds who to contact and the messages. Buttons open WhatsApp or the mail app
  with the text ready; HQ sends nothing. "Followed up" marks are saved on that device only.
- **Marketing** pages share one plan and stay loaded once opened, so an unsaved brief survives visiting other pages.
- Telegram actions call the CreatorFlow server (`VITE_CF_API_URL`, default
  `https://creatorflowai.prodxstore.com`) at `/api/hq/reports`; the bot token stays there.
  See `docs/hq-portfolio/README.md`.
- Store data lives in the `pxs_*` tables (admin-only via RLS); checkout runs at
  `pay.prodxstore.com` through the `pxs-checkout` and `pxs-razorpay-webhook` edge functions
  (`supabase/functions/`).
- **Needs you:** the action queue on the overview, ranked in `src/needs-you.ts` from numbers `hq_metrics` already returns.
- **Styling:** all colours are tokens at the top of `src/styles.css`. Indigo is for the brand and primary actions,
  green/amber/red for status, indigo/rust for chart series.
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
