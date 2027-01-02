# Team Logbook

One line per completed workflow. Newest at the bottom.
Format: `YYYY-MM-DD | type | summary | branch/PR | status | pending approvals`

2026-11-27 | feature | Auto DM: Instagram/Facebook comment-to-DM + DM keyword replies (Meta webhook, send queue, rules UI, Creator+ gate, "Coming soon" until Meta keys) | feature/auto-dm | review + PR | merge to main; run migration 20261127150000_auto_dm on production; set META_WEBHOOK_VERIFY_TOKEN; Meta App Review
2026-11-27 | feature | ProdXStore Phase 2: HQ gets a Store section (sales, orders, products, reviews, messages, subscribers, offer banner) + All-revenue strip; pxs_* migrations and checkout edge functions recorded in repo; webhook skips CreatorFlow payments | feature/hq-store | PR | merge to main (deploys hq.prodxstore.com); then admin.prodxstore.com redirects to hq

## HQ View button for unlisted products (2026-12-31)
- UI only, `hq/`: View opened a "We couldn't find that product" page for products not shown on prodxstore.com. It is now disabled there and says why, and the save message no longer claims an unlisted product is live.
- Evidence: hq build passes, 120/120 hq tests, Products page checked with sample data. Pending: code review. Deploys were rate limited by Vercel on 31 Dec; merging this deploys #119 too.

## HQ shows the real store products (2026-12-31)
- UI only, `hq/`: the overview list and product selector came from four fixed names, two of which (Shubhodayam, ProdX Split) aren't store products. They now read `pxs_products`, the table prodxstore.com reads, and mark each product as on the website, not on the website or switched off. Marketing pages keep the brief-based list. No product data was changed.
- Evidence: hq build passes, 120/120 hq tests, desktop and phone screens checked with sample figures. Pending: owner check with live data, code review.

## 2026-11-27 — Voiceover overlap (bug, small) + ProdXStore Phase 5 start
- Fix: AI clip audio (hybrid/native) now ducks to 12% under the voiceover; regression test `voiceover-overlap.test.ts`. PR #89. Evidence: 127/127 tests, tsc clean, build passes.
- Phase 5: KidsStories-Mega-pack PR #1 points India checkout to pay.prodxstore.com/checkout/kids-stories-bundle.
- Held: Mega Prompt Vault (relies on SuperProfile email delivery; no /thank-you page), Prompts Pack (not in store, price unknown), kids worksheets + metaads (repos not accessible from this session).
2026-12-23 | feature | HQ portfolio: business registry, de-duplicated server-side ledger/totals (live vs test, missing data labelled), costs, Store gets Admin-prodxstore features (items/add-ons, fulfillment, refunds, delivery, customers); consolidated daily Telegram report + alerts on the existing bot/scheduler, allowlisted private recipients, idempotent delivery — all off by default. Evidence: 71 SQL asserts, 153/153 vitest, tsc + both builds, totals matched production payment rows | feature/hq-portfolio | PR | merge; apply 20261223150000 + 20261223160000 on production; deploy main app + creatorflow-hq; owner switches report on; 20261223170000 (alerts cron) only if alerts approved

## Marketing automation — M0 checkpoint
- Added [Marketing automation M0 readiness and delivery plan](../../docs/MARKETING_AUTOMATION_M0.md) on `docs/marketing-automation-m0`.
- Source review identifies reusable creative, content-plan, rendering and publishing modules; multi-product registry, hosted rendering and exact-version approval are pending. Documentation only: no runtime tests, paid generation, publication, schema updates or deployment. Owner review before merge or implementation.


## Marketing automation — M1 checkpoint
- Implemented [M1](../../docs/MARKETING_AUTOMATION_M1.md) on feature/marketing-m1: HQ draft briefs, four product identities, explicit owned kit and registry mapping, authenticated admin API, no paid generation or publication.
- Seven native Node fixture tests passed; full builds, live/staging authorization and owner acceptance pending. No production changes.

## Marketing automation — M2 checkpoint
- HQ campaign intelligence: saved owner-scoped research evidence, separate AI suggestions/manual observations, bilingual 30-day draft calendar, exact INR manual cost estimate, JSON export. No new provider/credits/schema or publishing action. See [M2](../../docs/MARKETING_AUTOMATION_M2.md).
- Native Node fixture suite: 13/13 passed (6 M2 + 7 M1); full builds and staging authorization remain pending. M1 preview checks both successful at start of M2. Review before merge or deploy.

## Marketing automation — M3 checkpoint
- HQ creative studio: 30/60-second product-specific bilingual draft hooks, exact selected fact and CTA, six-scene storyboard, local owned-media preview/manifest, draft QA, SRT and JSON promo-scene handoff. No paid AI calls, rendering or publishing. See [M3](../../docs/MARKETING_AUTOMATION_M3.md).
- Native Node fixture tests: 19/19 passed (6 M3 + 13 regressions). M2 preview checks both successful at M3 start; M3 full build and staging acceptance pending.

## Marketing automation — M4 checkpoint
- HQ rendering integration: existing private upload + project reservation + durable worker queue, gated by explicit HQ/server flags; 1080p portrait MP4, optional owned narration, render history, cancel/retry/status. No paid provider calls or deployment. See [M4](../../docs/MARKETING_AUTOMATION_M4.md).
- 24/24 native fixtures and actual local FFmpeg 30s/1080x1920/30fps silent synthetic smoke passed. Hosted Supabase/worker, full build and paid AI orchestration pending; M3 both Vercel previews passed before M4.

## HQ 2.0 and follow-ups (2026-12-31)
- SPK's plan, `hq/` only: 7 modules with sub-pages (`src/nav.ts`), executive overview, product selector, marketing split into screens, social connection cards, Workflows / Scheduled jobs / Integrations / Audit log / Settings, collapsible sidebar, dark/light/system themes, indigo design system. Old links still work.
- New Follow-ups page: unpaid checkouts, balances, renewals, low credits and leads with WhatsApp/email messages ready. Opens the owner's own app; HQ sends nothing.
- No database, credit, payment or auth changes. Audit log covers Razorpay webhooks and Telegram deliveries only; recording HQ's own changes needs a migration (not done).
- Evidence: hq build, 117 hq tests (8 new), pages checked at desktop/tablet/phone with sample data. Pending: owner check with live data, code review.

## HQ YouTube connection status (2026-12-31)
- HQ no longer says "Reconnect required" just because YouTube's one-hour token expired. It shows that only when renewal is impossible or Google rejects it. Verify renews in memory and stores nothing. Scheduling and publishing keep the strict check.
- Evidence: typecheck, 162 app tests, hq tests incl. 5 new. Pending: check on the live connection, code review.

## HQ icons (2026-12-31)
- UI only, `hq/`: Lucide icons (same set as the main app) on card titles, tabs, action buttons, today's figures and publishing platforms. Social accounts page rebuilt with platform marks and coloured status badges. New free dependency in hq: `lucide-react`.
- Evidence: hq build passes, 104/104 hq tests, all pages checked at desktop and phone widths with sample data. Pending: owner check, code review.

## HQ premium redesign (2026-12-31)
- UI only, `hq/`: sidebar + phone bottom bar, Ctrl/⌘ K menu, ranked "Needs you" queue, Overview/Customers/System health views, Marketing split into steps, midnight blue dark and light themes, Store reloads with the refresh button. New free dependency: `@fontsource-variable/geist` (font). No database, credit, payment, auth or server changes.
- Evidence: hq build passes, 104/104 hq node tests (3 new), pages checked at desktop/tablet/phone widths with sample data. Pending: owner check with live data, code review.

## Main verification repaired (2026-12-31)
- Regenerated `src/routeTree.gen.ts` (missing `/api/public/hooks/hq-dry-run`) and pointed the provider import guard at `providers/image-request.server.ts`, where the image handler moved. Added checks for auth, then charge, then provider order, and for who may load the handler. No app behaviour changed.
- Evidence: typecheck clean, 162/162 tests, build and render e2e pass. The publish-approval DB script needs Docker and runs in CI.

## Hotfix: retired AI model (2027-01-01)
- Symptom: Business Promo "Couldn't start generation". Ledger error: OpenRouter 404, `google/gemini-2.5-flash` is no longer available. Every text AI feature used it or `gemini-2.5-pro`.
- Fix in `src/lib/ai-provider.ts`: 2.5 Flash goes to `gemini-3.1-flash-lite`, 2.5 Pro to `gemini-3.8-flash`; one retry on another model when a model is gone (not for Promo Studio, whose budget is fixed up front). Least thinking by default so answers aren't cut short.
- No change to credits, prices or plans. Not yet called against the real OpenRouter API: the key exists only in production.

## Promo videos shown properly (2027-01-01)
- Symptom: finished promos appeared as plain colour cards; the Review step lost its video after a refresh; YouTube Short / Facebook Reel promos opened in a wide frame.
- New promos save a small cover (`src/lib/video-poster.ts`). Older ones show a frame of their own video. A promo with no saved file says so. Cards and the project player use each promo's own shape.
- No database, credit, plan or auth changes. Open: promos are made without voice or music even when chosen (needs SPK's decision, voice costs credits); square ads are drawn wide first.

## Promo voice and music (2027-01-01, branch only)
- Business Promo now uses the voice and music people choose; before, every promo was silent. `src/lib/promo-audio.ts` makes one clip per scene through `/api/tts` at its existing price (1 credit per 100 characters, 2x for some Indian languages). Voice is made before images, and finished clips are reused on a retry, so nothing is paid twice.
- Music is made in the browser (`product-reel/sound.ts`, same file as the Photo reel branch): 0 credits. The estimate shows voice credits.
- No price, plan or database change. Evidence: typecheck, tests, build, and real Chrome renders with sound measured. Pending: a signed-in run with the real voice provider, iPhone check, SPK approval.

## App cleanup, free video and server guards (2027-01-01, branch fix/app-cleanup, on top of promo voice)
- Thumbnail planning now needs sign-in. Thumbnail helpers and line shortening check the plan and are capped at 40 an hour. Promo plan, scene rewrite, ad copy and SEO charge on the server: same credits as before.
- Plans without videos get one video with a watermark. `/videos` and `/projects` are open to everyone; starting a second video is refused on the server. The free video is a 0-credit `free_video` ledger row, so no migration.
- Hidden: Series, AI Tools, Auto DM. AI Studio opens from Projects; SEO and Repurpose from Captions. Post Creator no longer runs on a schedule. 16 unused files removed.
- New AI images go to storage with a small preview in the project row. Square promos are drawn square. Telegram webhook secret is stored as a hash after the next message.
- Landing: free-video note, watermark and publishing answers corrected, coming-soon tools section removed.
- No price, plan-limit, migration or data change.
- Code review: 6 findings, all fixed (music allowed in the free video, WebM exports count as the free video, server renders need a video plan, library can't delete a picture Images uses, white behind transparent previews, clear message when voice runs out of credits). Evidence: typecheck, 181 tests, build, watermark and square checked in Chrome. Pending: signed-in run as a free user, SPK approval.

## Auto DM pre-launch fixes (2027-01-02, branch fix/auto-dm-prelaunch)
- `/auto-dm` opens again: admins see it in the menus; everyone else gets the waitlist page by direct link only. Creator/Pro locking is still enforced on the server.
- Rule order: a rule for that post, then keyword, then any comment (was: oldest rule wins).
- The public "Sent you a DM" reply goes out only after the DM was sent; it waits while the DM is queued and is skipped if the DM failed.
- New `AUTO_DM_LAUNCHED=true` env var is needed to go live, so saving the Meta keys for testing can't open the page to users before App Review.
- Privacy page describes Auto DM data. Webhook events are pruned every 5 minutes by the publish worker (30-day limit), and events for accounts not using Auto DM are stored without content.
- No migration, price, plan or credit change. Pending: test with a real Meta app, SPK approval.

## Auto DM on YouTube (2027-01-02, branch feature/auto-dm-youtube)
- YouTube channels join Auto DM. No DMs exist there, so a matching comment gets a public reply with the link. New comments are checked about every 5 minutes.
- One new rule can be saved for several accounts (Instagram, Facebook, YouTube) at once.
- Needs the extra Google permission `youtube.force-ssl`, asked for only from Auto DM. The owner must agree before replies switch on, and the channel is checked to be theirs.
- Caps: 100 replies a day per channel, 150 across the app (`YOUTUBE_DAILY_REPLIES`), because Google allows 10,000 units a day and a reply costs 50.
- Before launch, the Auto DM server functions now refuse non-admins, not just the page.
- Correction: the 30-day deletion added earlier today did not run while the app was idle, because the publish worker is only called when a post is due. It now runs in the database.
- Needs migration `20270102090000_auto_dm_youtube.sql`: not applied, needs SPK approval. No price, plan or credit change.
