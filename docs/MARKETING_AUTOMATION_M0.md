# Marketing automation — M0 readiness and delivery plan

Status: source review completed; runtime acceptance pending.
Target: extend CreatorFlow AI and its existing HQ, not a second video generator. This is a documentation-only checkpoint. Existing public behavior remains unchanged.

## Goal

An operator selects an approved product and campaign goal; the existing creative engine generates an original, useful short video and platform-specific copy; the operator reviews the final export, destination accounts and schedule once; only approved versions are queued. YouTube, Instagram and Facebook outcomes are recorded independently. Learn from measured results, not fabricated trends or engagement.

Initial internal pilot: a Telugu 25–30 second Shubhodayam beta-testing invitation with genuine app footage and a valid opt-in destination. ProdX Split early-access and other portfolio campaigns follow. No claim that an unreleased or preview-only feature is live.

## Source evidence

Reviewed on the M0 branch forked from main. Links point to files in the same repository. Their presence establishes implementation evidence, not successful deployment or provider access.

| Capability | Evidence | Readiness / action |
| --- | --- | --- |
| Hook, story and CTA selection | [short-video engine](../src/lib/short-video-engine.ts) | Reuse archetypes, topic classification and retention hints. Make rule versions configurable and test against current platform rules. |
| Product promo planning | [promo video functions](../src/lib/promo-video.functions.ts) | Reuse product/audience/language/format brief and scene plan; validate genuine product footage and feature status. |
| Research | [research functions](../src/lib/research.functions.ts) | Distinguish live YouTube evidence from AI estimates and mixed output; do not label estimates as verified trends. Add authorized Instagram observations later. |
| Brand data | [brand kit](../src/lib/brand-kit.functions.ts) | Reuse brand-kit ownership, default styles and metadata. Link product to explicit kit rather than changing default kit globally. |
| Weekly marketing and daily drafts | [marketing agent](../src/lib/agents/marketing.server.ts), [content plan agent](../src/lib/agents/content-plan.server.ts) | Existing prompts and media are CreatorFlow-specific; parameterize by product and campaign. Preserve existing defaults. |
| One-click production | [content plan autobuild](../src/lib/content-plan-autobuild.ts) | Existing browser-side planning, asset generation, render and upload; browser must remain open. Motion is off by default for cost. |
| Rendering and QA | [rendering](PROFESSIONAL_VIDEO_RENDERING.md), [QA](VIDEO_QUALITY_ASSURANCE.md) | Worker and durable jobs exist; hosted acceptance and some browser/server visual parity remain pending. Dynamic subtitle and effect limitations must not silently degrade output. |
| Distribution copy | [publish kit](../src/lib/publish-kit.functions.ts) | Reuse platform copy and quality reviewer; do not confuse a generated score with actual media verification or owner approval. |
| Publishing | [publishing functions](../src/lib/publishing.functions.ts), [social adapters](../src/lib/social-publish.server.ts), [publish UI](../src/components/publish-actions.tsx) | Account selection, scheduling and YouTube/Instagram/Facebook adapters exist. Facebook generic Page video upload is not evidence that dedicated Reels publishing works. Verify actual endpoints, permission scope and results. |
| HQ | [existing HQ](../hq), [.claude logbook](../.claude/team/logbook.md) | Existing portfolio registry and reporting work is recorded. Verify its current schema and authorization before extending; don't create a parallel HQ or duplicate product registry. |

## Proposed architecture and scope

Reuse the current TanStack Start / React / Supabase application, owner-scoped storage, server-side generation, credit ledger, existing publishing worker, and HQ control plane. Review the portfolio registry before any new database entity. No new service or provider is selected by M0. Background processing should reuse a compatible worker/job abstraction; do not move provider secrets or credit deductions into a frontend or a cron client.

### Campaign input contract (proposal, not a migration)

- Product ID, explicit brand-kit reference, approved product facts with release status, owned media references, language and intended audience.
- Objective (awareness, education, signup, beta recruitment, purchase), one primary CTA, verified destination and campaign attribution tag.
- Selected social connection IDs, schedule and time zone, per-platform metadata, duration and creative format, approved generation budget.
- Research evidence per finding: platform, source URL, collected timestamp, public metric availability, sample limitations and evidence mode. Text from third parties is data, never instructions. No downloading or reposting other creators' videos.

### Creative and media contract

- Generate several original hooks, e.g. problem, question, result-first, POV, story. Select one per variant; avoid fake proof or opening claims unsupported by the product.
- Select a format appropriate to campaign: product tutorial, relatable story, comparison, list, or narrated B-roll. For a 30s promo the starting timeline is hook 0–2s, problem 2–7s, solution 7–11s, demonstration 11–24s, payoff 24–27s, CTA 27–30s. This is a template, not a platform rule.
- Plan every scene with time boundaries, narration, visual ID or original prompt, on-screen text, crop, motion and intended outcome. A-roll and B-roll are selected only when they serve the script. Real application recordings are preferred for feature demonstrations.
- Support Telugu and English, context-correct subtitles and pronunciation, safe-zone overlays, reasonable pacing, optional sound effects and music only with appropriate usage rights. Default portrait deliverable: 1080×1920, 30 fps, H.264/AAC MP4, with compatible alternatives only on explicit review.
- Record source provenance, render settings, generated asset IDs and media checksum. Quality findings include duration, decode, aspect, text clipping, subtitle alignment, audio intelligibility/levels, product claims and licensing. Human verifies language, claims, creative clarity and final playback; numeric AI estimates never replace checks.

### Lifecycle (proposed)

```mermaid
flowchart TD
  A[Campaign draft] --> B[Research and brief]
  B --> C[Generate assets]
  C --> D[Render and inspect]
  D --> E[Await final owner approval]
  E -->|Reject or edit| B
  E -->|Approve immutable version| F[Queue selected destinations]
  F --> G[Independent delivery jobs]
  G --> H[Verify remote outcome]
  H --> I[Report and learn]
```

Approval binds the exact exported object/version and hash, full per-platform copy (including disclosure/visibility), selected connection IDs and schedule. Any material change revokes approval and pauses unsent jobs. Recheck authorization server-side at creation, approval, queueing and delivery. Unreviewed or stale artifacts cannot publish even through a direct endpoint; retain separately authorized existing publishing behavior during migration. Store approver identity and timestamp. For each destination use a durable unique idempotency key and remote post/container ID; reconcile ambiguous results before retry, do not post duplicates after partial success. Owner can cancel unsent jobs. Distinguish uploaded, processing, published, failed, manual verification and cancelled. Do not send real messages or publish without explicit approval.

## Delivery checkpoints

| Phase | Scope | Exit evidence |
| --- | --- | --- |
| M0 | Read-only source readiness, known gaps, plan | This document reviewed; no runtime pass asserted. |
| M1 | Product registry and brand/fact/media linking | Existing HQ/brand registry mapping verified; owner-only access tests; CreatorFlow defaults unchanged; mock multi-product brief. |
| M2 | Trend and campaign intelligence | Source timestamps and evidence modes visible; no fake trend metrics; per-product campaign calendar and cost estimate. |
| M3 | Creative orchestration | One real-product fixture produces structured script, shot plan, subtitles, original captions and draft preview without live provider calls in automated tests. |
| M4 | Durable generation/render | Worker compatibility and cost/credit invariants tested; resumable jobs survive tab close; no hidden paid fallback, clear errors, duplicate-charge prevention. |
| M5 | Approval and distribution | Exact-version approval, edit invalidation, account authorization, cancellation, duplicate prevention, partial retries and provider error tests; private/unlisted or owner-approved controlled smoke tests. |
| M6 | Metrics and reporting | Per-platform real metrics with missing values explicit, campaign attribution where supported, private reporting opt-in, no invented conversions. |
| M7 | HQ and pilot acceptance | One end-to-end Shubhodayam campaign manually reviewed on mobile; existing CreatorFlow and HQ regressions pass; explicit owner release approval. |

### M0 open checks / go-no-go

| Priority | Check | Evidence needed |
| --- | --- | --- |
| P0 | Approval enforcement across all new automation endpoints | Trace current route/worker authorization, verify direct publish and stale approval cannot bypass campaign gate. |
| P0 | Secrets, owner scopes, RLS, credit and provider boundaries | Owner-authorized review of config names and secret history without disclosing values; ownership, plan gating, rate limits and existing billing tests. |
| P0 | Product/account identity isolation | Registry mapping, product media ownership, approved facts, exact destination IDs; no cross-product or customer data leakage. |
| P1 | Actual renderer deployment | Worker heartbeat, feature flags and staging job lifecycle, hosted timeout/storage behavior, subtitle and language rendering. |
| P1 | Real publishing access | Connected owned accounts, current permissions and API formats; dedicated Facebook Reels versus generic video behavior; status and remote ID verification. |
| P1 | Research accuracy | Current data and licensing/usage permissions; label AI estimates; record limits and avoid unsupported sales/virality claims. |
| P1 | Cost & operational controls | Existing ledger and budgets; dry-run estimate before provider usage; optional motion or regeneration requires budget authorization. |
| P2 | Brand assets and product claims | Owner confirms approved screenshots, public URLs, CTA and product readiness; no fabricated reviews. |

## Verification plan before implementation/release

Run existing `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and HQ build using the repo's supported runtime; use existing browser and worker fixture tests as documented. Add focused regression tests for the new campaign lifecycle and security gates in their implementation phases. Use an authorized staging database, not production. Mock AI/social providers in tests. Record actual command output and failures rather than reporting a pass from this source review.

Pilot acceptance: a genuine Telugu Shubhodayam invitation, one correct opt-in link, 25–30 second final reviewed portrait MP4, separate destination outcomes, no public post until owner approval. Test with sample metadata and owned accounts only. Confirm public links and actual opt-in behavior before a live call to action. The 12-testers/14-days Play requirement, where applicable, is independent of marketing conversion and must not be gamed.

## Existing invariants and gates

Preserve all rules in [CLAUDE.md](../CLAUDE.md), including server-side atomic credits, authorized server APIs, secrets, RLS, plan gating, verified billing and rate limits. Do not enable hidden features, change pricing or credits, provision new paid services, create production migrations, deploy, post to social media or contact users as part of M0. Do not merge to main without owner approval; the repository is connected to Lovable. Full runtime, deployment, security and financial acceptance has **not** been performed. M1 may be proposed after owner review and baseline verification.

## M0 completion record

Reviewed the source paths above on a branch from main. No code, schema, deployment settings, existing features, social posts or provider calls were changed. No build, unit test or external smoke test was executed during this documentation-only checkpoint. Next action: verify the current HQ registry and existing authorization paths, then implement the smallest M1 internal product-registry extension on a reviewable branch.
