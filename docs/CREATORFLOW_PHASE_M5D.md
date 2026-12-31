# M5D — background dry-run execution and failure recovery

## What is implemented
- Separate POST hook `/api/public/hooks/hq-dry-run`: dedicated secret (constant-time comparison), server-configured owner UUID, current admin-role check, default disabled, no caller-selected user or job.
- No changes to existing real publishing/agent cron, scheduled_posts, OAuth credentials, provider clients, or publishing/AI adapters. The worker calls only the previously protected HQ approval/simulation workflow and uses stored account snapshots. No real publishing switch exists.
- Each approved and queued reel is initially manual; an administrator must explicitly enable automatic dry-run on that record. Time is the exact approved UTC timestamp, displayed as IST. A tick filters only opted-in, due records for the configured owner, at most 10, and stops starting new work after 20 seconds. No browser session is needed after a scheduler is configured.
- The existing approval and schedule revision CAS protects pause, cancellation, approval revocation and competing ticks. A stale approval is paused when picked up; invalid protected records are skipped or reported as errors. No social posting can happen even if the worker runs concurrently.
- Retriable simulation blockers are stored with exponential delay (1, 2, 4, 8 minutes; 5 total attempts). The actual dispatch time is rounded by scheduler interval. Exhausted records remain blocked with automatic processing disabled; cancel or submit a fresh approval revision. Temporary database failure that prevents journal writes is returned as a tick error and may recover on the next tick; not a recorded attempt.
- HQ Publishing queue presents worker configuration, per-record enable/pause, next attempt time, attempts, simulated/blocked/exhausted counts, last result and journal. Counts cover the recent displayed queue, not a global metric; refresh to see latest results. Notifications are in-app only, not Telegram/email/push. An authenticated tick returns bounded aggregate counts only. No independent worker heartbeat or global audit log.
- No new schema, dependency, paid API, or deployed cron configuration. Unit tests use protected row fixtures; live PostgREST JSON filters, scheduling frequency, and authenticated browser flow need acceptance testing.

## Optional activation, only AFTER merge and deployment
A disabled endpoint is deliberate; deployment alone cannot activate unattended processing. The owner can choose a modest 5-minute interval or another existing scheduler within their quota. Do not reuse the real publishing secret. See official [Supabase Cron](https://supabase.com/docs/guides/cron), [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions) and [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net).

1. In CreatorFlow backend hosting environment, set server-only `HQ_DRY_RUN_WORKER_OWNER_ID` to the intended existing admin's UUID, `HQ_DRY_RUN_WORKER_SECRET` to a new cryptographically random >=32-character secret, and `HQ_DRY_RUN_WORKER_ENABLED=false` initially. Redeploy and confirm the hook refuses unauthorized requests. Never expose the secret to HQ or source control.
2. In the existing Supabase Vault, create a separate secret named `hq_dry_run_worker_secret` containing the same value. Ensure pg_cron and pg_net are enabled (existing project already has cron migration definitions; verify actual hosting state beforehand). Use a dedicated cron job, not the actual publishing or agent job.
3. After explicitly approving activation, set `HQ_DRY_RUN_WORKER_ENABLED=true`, redeploy, and schedule the SQL below from the database administration context. This is an operator snippet, NOT an automatically applied migration. It must run with access to the Vault secret. Fixed official deployment origin prevents arbitrary URL injection. The secret is never embedded in the cron command.

```sql
select cron.schedule('hq-dry-run-worker', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://creatorflowai.prodxstore.com/api/public/hooks/hq-dry-run',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-hq-dry-run-secret', s.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets s
  where s.name = 'hq_dry_run_worker_secret'
    and length(s.decrypted_secret) >= 32;
$job$);
```

4. In HQ, approve a synthetic owned reel, choose an owned eligible account, queue it and opt into automatic dry-run. Verify journal results and retry behavior. No provider verification or publishing is triggered by the background worker.

Emergency stop: pause the individual reel in HQ; for all background simulations, unschedule the dedicated cron job (`select cron.unschedule('hq-dry-run-worker');`) and set the backend enable flag false then redeploy. Unscheduling prevents future ticks; an in-flight call can finish, but it can only simulate. Per-record pause uses atomic revision checks. Existing unrelated cron jobs must not be changed.

## Verification
`node --test hq/tests/*.node-test.ts` — 58 passing (52 prior + 6 new). Mocked tests cover auth, owner and role isolation, opt-in, future due, concurrent ticks, global stop, per-record pause, approval revocation, exponential retry and exhaustion. No real account, payment or publishing calls. No production cron, secret, or database rows were changed.
