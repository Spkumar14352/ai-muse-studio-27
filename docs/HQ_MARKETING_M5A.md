# M5A — reel approval management

M5A adds an admin-only, owner-scoped review workspace after M4/M4C rendering. It does not post, schedule a queue, connect social accounts, call AI providers, or charge credits.

## Workflow
1. Open a completed HQ render (recent 50 completed jobs, filtered to HQ path/scene IDs).
2. Review its private signed MP4 (15-minute URL), source product/brief/facts/CTA/destination and technical metadata.
3. Select target platforms from the original creative, edit titles, captions, hashtags and optionally specify a future publishing intent in browser-local time (stored as UTC ISO timestamp; max 180 days). Limits are conservative app limits, not claims about current platform API limits.
4. Submit the exact packet as a new pending revision. Approve only a persisted pending revision, with all five human attestations. Editing/resubmitting clears prior checklist state. Request changes or reject with a required reason. Revoke an approval with a required reason before editing again. New footage requires a new completed render.
5. Approved scheduled intents appear in the calendar, **not** an active publishing queue. Nothing is posted.

## Security and persistence
- Existing `professional_render_jobs` is service-role only (migration 20261127160000; RLS and revoked anon/authenticated grants). Store the versioned review journal in `output_metadata.hq_approval`, not in client-editable project metadata. Preserve technical output metadata. No schema migration or new storage bucket.
- Existing HQ route checks bearer, admin role, allowed origin and request limit. Every service-role job/kit/project query uses the owner ID. The completed job, project, lease, completion timestamp and exact private output path are validated. Storage metadata must match expected MP4 size and MIME. A selected creative is independently rebuilt against the current owned brand kit, selected fact, calendar theme and existing manifest; the source plan and manifest fingerprint are frozen at first submission. Existing project metadata is not an authorization record.
- Atomic optimistic revision comparison uses PostgREST JSON path filter on the protected row along with completed status, owner, lease, path and completion time. A stale/concurrent write must reload, never blindly retry. Journal records exact submitted/approved packet, reviewer, time, action, reason and checklist as appropriate. Bound journal to 30 actions; stop new submissions after revision 28 to retain room for decision/revocation. Service-role operators can modify the protected table; this is not a cryptographic or independently immutable audit ledger.
- A source change after review blocks fresh approval. Revocation remains possible even when the source is stale. There is no byte-level output hash; job/lease/path, technical byte count and owner are the identity checks. A future publishing worker must revalidate the protected approval status/revision, current kit, exact output, destination, scheduled intent, current platform permission and content before any external side-effect. Approved intent alone is not proof of current readiness; the calendar does not preflight each item.
- No production configuration or database row changed in implementation. Live hosted Supabase CAS filter, RLS isolation, signed URL and stale-source behavior require staging acceptance with owned completed synthetic test media. Unit tests simulate the protected repository and verify the predicates/transition semantics; they do not execute real PostgREST transactions.

## Verification
`node --test hq/tests/*.node-test.ts` passes 39 tests (33 M4C regressions + 6 review tests). Mocked route covers owner rejection, storage absence, creative tampering, stale brief, simultaneous initial submission, checklist, state/revoke and schedule validation. No paid calls. Existing M4C worker rollout is independent; M5A requires no extra worker code.
