# CreatorFlow AI M5C — publishing and scheduling (dry-run only)

## Workflow
1. Finish a rendered reel, review its exact MP4, submit approved platform copy and planned time, and approve the packet in Reel approvals (M5A).
2. Connect the intended social accounts in CreatorFlow Connections and refresh Social accounts (M5B). Previously recorded requested scopes alone are not sufficient; the destination must have provider-response scope metadata, required recorded scopes, enabled configuration and non-expired connected status.
3. In HQ Marketing > Publishing queue, select one owned destination for each approved channel. Enqueue a dry-run. It binds the approval revision and SHA-256 digest of the exact saved binding, copy, schedule and checklist. The approved UTC timestamp is authoritative; the queue displays IST, and a null timestamp means immediately due.
4. At/after the due time click Run due dry-run. The server rebuilds the approved brief, validates the exact owned completed render and storage metadata, reloads destination membership and recorded grants, and compares the exact account ID. A pass records `simulated`, not `published`. No upload, posting, provider HTTP calls, refresh token calls or writes to scheduled_posts occur.
5. Failed source/destination checks record `blocked`. Restore the exact account/source and retry manually (max 5 attempts). Cancel a queued/blocked record; stale approvals cannot run. An approval revision can create only one dry-run; a changed packet/time requires revoke and fresh approval. Past approved intent may be simulated explicitly after its due time.

## Persistence and concurrency
No DB schema or production configuration changes. `professional_render_jobs.output_metadata.hq_dry_run` is protected by the existing service-role-only table. The journal is bounded (50 events). Both approval and dry-run CAS writes compare approval revision and dry-run revision, owner, completed status, path, lease and completion time. Concurrent writes reload, never blindly overwrite. No new publishing worker, cron, social API call, live account validation, or production credential change is introduced. Account metadata is a stored snapshot, not verified current permission. The simulation cannot prove current external permission or successful posting; future real publishing must revalidate under a new explicit authorization and idempotent transactional design. Queue lists the most recent 50 completed renders and is not a durable background runner.

## Tests
`node --test hq/tests/*.node-test.ts` — 52 passing (46 prior + 6 integration tests) using an in-memory repository and fixtures. Tested unapproved and cross-owner rejection, exact channel selection, no credentials in DTO, concurrent create/run/revoke, not-yet-due handling, cancellation, stale source and missing exact storage object, missing recorded grants, changed destination ID, bounded explicit retry path. No real social or paid API calls. Actual authenticated hosted Supabase acceptance is pending; mocked CAS is not a live PostgREST transaction.

## Safety
No real publishing switch, paid API, automatic external dispatch or background scheduler exists in M5C. A future M5D can introduce a durable background dry-run worker, retry/backoff, dead-letter and observability before enabling real posting. Preview deploy and runtime smoke checks are recorded separately in PR.
