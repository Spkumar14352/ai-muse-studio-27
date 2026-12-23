-- HQ Phase 2, OPTIONAL: run the alerts check every 5 minutes.
-- DO NOT APPLY until the owner approves alerts. Nothing is sent even after this runs until an alert type
-- is switched on in HQ > Reports and at least one recipient is allowlisted, because the endpoint checks both.
-- Reuses the existing endpoint and secret of the "agents-scheduler" job; it only adds {"job":"hq-alerts"}.
-- Rollback: select cron.unschedule('hq-alerts');
create or replace function public.trigger_hq_alerts()
returns void language plpgsql security definer set search_path = public, vault, net as $$
declare _secret text; _site text;
begin
  select decrypted_secret into _secret from vault.decrypted_secrets where name = 'publish_cron_secret' limit 1;
  select decrypted_secret into _site from vault.decrypted_secrets where name = 'publish_site_url' limit 1;
  if _secret is null or _site is null then return; end if;
  -- skip the HTTP call entirely while every alert is off
  if not exists (select 1 from public.hq_report_settings
                  where alert_purchase or alert_fulfillment_failed or alert_payment_issue or daily_enabled) then return; end if;
  perform net.http_post(
    url := rtrim(_site, '/') || '/api/public/hooks/agents-scheduler',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', _secret),
    body := '{"job":"hq-alerts"}'::jsonb,
    timeout_milliseconds := 30000
  );
end $$;
revoke all on function public.trigger_hq_alerts() from public, anon, authenticated;

do $$ begin perform cron.unschedule('hq-alerts'); exception when others then null; end $$;
select cron.schedule('hq-alerts', '*/5 * * * *', 'select public.trigger_hq_alerts()');
