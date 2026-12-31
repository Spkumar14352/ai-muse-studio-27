# M9 — Workflow acceptance and controlled launch preparation
## Scope
M8 PR #109 merged before M9. The M9 application change adds a read-only acceptance snapshot beneath the selected owned completed reel in HQ > Marketing > Reel approvals. It is not a real publishing integration, approval, permission grant, provider verification, or a declaration of launch readiness.

## Checks
The new admin-only `approval-acceptance` action is hosted by the same owner-scoped JSON marketing route. It reuses the actual approval source validation (current kit version, source plan, exact current binding, technical render metadata), expected MP4 storage path/MIME/size, existing review checklist, dry-run digest/revision, latest successful simulate history, and stored account eligibility checks used by the queue. The selected destination channels must match the approved packet. After inspection, the endpoint rereads the protected job and rejects a changed output, technical metadata, approval, or simulation record. It does not create signed URLs, disclose tokens/account identifiers, modify rows, start a worker, call a provider, or create social posts. Source/account checks are point-in-time, not a transactionally locked release grant.

Possible outcome: **simulation-verified** only when all five required checks pass; any missing, pending, unknown or blocked check yields **action-required**. Provider identity and actual publication remain explicitly pending; `actualPublishingAuthorized` is always false. The diagnostic JSON is an operator snapshot, not a release token or substitute for fresh real publication authorization. Refresh after changes.

Recovery instructions distinguish stale approval, missing render, future schedule, cancelled record, blocked/exhausted attempts, inconsistent history and changed or unavailable destination. Do not edit protected metadata directly or blindly retry. The existing queue's revalidation and attempt limit stay authoritative.

## Local verification
`node --test hq/tests/*.node-test.ts`: 79 passing (74 existing + 5 new). New tests cover wrong-owner rejection, read-only snapshots before approval, complete current approved simulation with network disabled, no credential or destination identifier leak, revocation, stale brief, missing storage, changed account, corrupt simulation history, attempt limit and future schedule. The fixture is not proof of actual production database data, OAuth grants, or real posting.

## Operator acceptance (after merge)
1. Sign in to https://hq.prodxstore.com/ using the authorized CreatorFlow admin Google account. Before M9 merge the live page was reached in a browser and showed this sign-in requirement; no authenticated data was accessed.
2. Confirm a real product brief and current purchase/opt-in URL. Review the full exported product reel and use only owned/authorized assets. The M8 draft is silent and was not published or approved.
3. Use the existing Social accounts read-only verification explicitly for the chosen existing account. Confirm correct account, identity and applicable scopes/permissions; no real posts.
4. Perform the existing hosted render, review, approve exact output, create a manual dry-run and run once. Ensure the account and content are correct. Then open the reel review and click **Check current workflow**. Verify five required checks pass, two live checks remain pending, and export evidence. Revoke/retry tests should use disposable test records with explicit authorization, not production marketing content.
5. Inspect mobile and desktop UI, and check hosted worker/account/DB status. A successful read-only snapshot does not prove live posting permission or actual platform delivery. Do not enable a real publisher or cron or spend credits without separate explicit approval.
6. For any future real publication, confirm channel, account, exact MP4/copy/destination, platform requirements, rights, and schedule. Do not mark simulated content published or fabricate engagement metrics. Actual posting remains disabled in this HQ workflow.
