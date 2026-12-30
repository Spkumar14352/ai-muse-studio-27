# Marketing automation — M2 campaign intelligence

Status: code implemented, fixture tests passed; full application and staging acceptance pending.

## Operator workflow

1. Save a complete M1 product brief (active mapped business, owned dedicated kit, confirmed release/goal, facts, audience, CTA and HTTPS destination).
2. In HQ Marketing, load up to 20 existing saved research reports for the signed-in owner. Select a relevant report. The existing CreatorFlow Research screen remains the place to run fresh research under its existing plan, credit and provider rules.
3. Review historic YouTube samples, if present, and separately labelled AI hook suggestions. Add up to 10 distinct manual Instagram or YouTube observations, with a valid source link, observation date and your own note.
4. Choose a start date in IST and proposed destinations. Preview 30 draft ideas (one unique reel/day, 30 seconds, supported product/language, six reusable creative formats, five product-specific themes, discovery/education/consideration stages). Every item carries the confirmed brief CTA and destination; footage instructions require owned, factual visuals. These deterministic ideas are not trend rankings and do not automatically optimize from the selected report.
5. Enter your estimated INR cost per unique reel and monthly budget. The calculator uses exact integer paise and counts each unique reel once, regardless of proposed cross-posts. No current provider price, cost quote, credit conversion or guarantee is inferred. Export the ISO-dated JSON draft, including the exact brief revision, selected evidence, observations, calendar and cost estimate. No schedule or publish action.

## Data provenance

- Existing research_reports rows: server-side authenticated admin, own kit/revision checked, active business mapping checked, and explicit report user_id ownership filter. No new migration or research row write. Selected read results normalized; raw findings are not returned.
- Saved YouTube sample is displayed only when report has youtube_data_api:v3 source marker, live/mixed mode, valid generated timestamp and supported YouTube video URL. This is the existing stored report's provenance label, NOT independent re-verification or fresh data. Missing/zero/unsupported metrics remain unavailable, previous formatted counts are historical/rounded, and no trend velocity or popularity ranking is asserted. A mixed report may have AI-generated hook proposals; display separately.
- Manual observations are owner-supplied and unverified; HTTPS allowlisted post/video links only, no fetching or scraping, no numerical claims calculated. No Instagram API integration yet.
- The calendar is a rule-based draft, not AI-generated creative assets or a verified trend-driven recommendation. Research evidence is associated by explicit operator choice. Plans live only in component state until manually exported; no persisted campaign library, scheduling, editing import or approval.

## Verification

Node 24: `node --test hq/tests/marketing-profile.node-test.ts hq/tests/campaign-intelligence.node-test.ts` — **13/13 passed** (6 M2 tests, 7 M1 regressions). Tests cover provenance downgrade, source URL normalization and host validation, duplicate evidence, missing metrics, dated observations, 30 unique date/theme-format pairs across year boundary in both languages/all products, IST midnight, malformed dates/platforms, exact INR arithmetic, and M1 profile invariants. Fixtures only; no live external provider calls.

M1 head Vercel preview status for both applications was success at the start of M2. M2 full root/HQ typechecks, lint, builds and runtime staging checks must still pass; package dependencies unavailable in the local tool environment. Verify actual research schema and owner isolation (non-admin, foreign kit, stale revision, foreign report), selected report labels, zero/empty evidence, calendar responsive layout, export contents, session reset, and regressions in existing paid Research, HQ and Brand Kit. No paid calls, provider changes, production DB writes, credits/pricing changes, deployment or actual social publishing were initiated by this implementation. GitHub may automatically run configured previews.

## Next

M3 creative orchestration: ingest reviewed briefs/plans and create original hook variants, structured script, shot plan, bilingual captions/voice direction, asset provenance and preview; use existing gated creative engine and preserve cost and credit invariants. Durable campaign history, asset selection, render, exact-version approval, distribution and outcome tracking remain later work.
