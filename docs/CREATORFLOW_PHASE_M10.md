# M10 — Controlled publishing integration (release candidate)
M9 merged at cc61ac03066ccd549f68748feae0047ff4895911. M10 adds a separate manual publishing path to HQ > Marketing > Publishing queue. It is OFF by default, preview environments cannot publish, and the dry-run worker remains simulation-only. The legacy studio publisher/scheduler is untouched; these flags do not disable it.

## Operator flow
1. Sign in to HQ as admin. Complete real render, review, approval and successful due simulation; M9's five protected acceptance checks must pass again on the server. Select the exact bound platform/account and inspect the approved title, caption and hashtags.
2. Open Controlled publishing. Select audience (YouTube defaults private; Meta public only), explicitly answer both child-directed and synthetic-content questions, confirm rights/disclosures and exact destination, then confirm the real provider request. Meta content requiring synthetic-content or child-directed review is unsupported here and blocked; do not mislabel it.
3. YouTube uses a resumable video upload with explicit audience and disclosures, category 22 (People & Blogs), subscriber notifications disabled, 32 MiB upload cap and single-channel identity check; no promise of Shorts classification or public visibility. Instagram creates one container, then requires an explicit second manual authorization to check readiness and publish if FINISHED; IN_PROGRESS is not a post. Facebook uses the dedicated Page Reels start, hosted URL upload, finish sequence. Meta reads Page token and tasks from the exact matching Page. No tokens or signed URLs are returned to the client. Source render URL expires in 15 minutes; large/slow uploads may fail.
4. The protected render metadata keeps one attempt per channel for that render job, including approval and simulation revisions, destination, options, started/updated timestamps, state and confirmed provider ID. The claim precedes any publishing write and CAS guards approval, dry-run, analytics and publication revisions. Existing approval/queue/analytics writes are blocked while a claim is in flight. If a provider effect may have occurred, state is uncertain or remains in_flight, and no retry is permitted. Operators must reconcile with the provider dashboard; **no reset or resend button exists**. Do not delete/recreate renders to bypass duplicate protection. A new render job is not globally deduplicated. The pending Instagram container is only reusable with the same approval, options and destination, never recreated automatically.
5. Submitted means provider accepted the request; it is not verified public availability. No engagement metrics are fabricated. M9 remains a simulation report. No automatic real scheduling or background retry.

## Activation (not performed)
Only after authenticated hosted end-to-end validation, provider approval/audit, account permissions, current Meta API policy review, render rights and explicit owner authorization, configure server runtime environment in the production deployment only:
- HQ_MARKETING_LIVE_PUBLISH_ENABLED=true
- HQ_MARKETING_LIVE_YOUTUBE_ENABLED=true (optional)
- HQ_MARKETING_LIVE_INSTAGRAM_ENABLED=true (optional)
- HQ_MARKETING_LIVE_FACEBOOK_ENABLED=true (optional)

The existing VERCEL_ENV must be production. Flags are checked server-side; setting false or removing the master switch blocks new attempts but cannot undo an already dispatched upload. No schema migration, cron change, provider configuration, secrets or paid API calls in this phase. Verify production policies/limits and provider account first. Live write tests require separate authorization. The synchronous server route is deliberately fail-closed but may time out; ambiguous effects need manual reconciliation. Account/source revalidation is point-in-time, not atomic across database and providers. Existing authentication/admin and owner scope are unchanged.

## Verification
Local node suite: 88 passed, zero failed, all provider write requests mocked. Tests cover default-off policy, explicit choices, in-flight CAS guard, protected history preservation, safe upload URL, no retries, YouTube private audience, Instagram processing/finalization, Facebook Reels sequence and all previous phases. Full live OAuth, actual API delivery and authenticated production UI verification are pending; mock tests do not prove external API compatibility. The production switch should stay off until these prerequisites are resolved.

## Official references
- YouTube videos.insert: https://developers.google.com/youtube/v3/docs/videos/insert
- YouTube resumable upload: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
- YouTube required minimum functionality: https://developers.google.com/youtube/terms/required-minimum-functionality
- Instagram content publishing: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/content-publishing/
- Facebook Reels publishing: https://developers.facebook.com/docs/video-api/guides/reels-publishing/
