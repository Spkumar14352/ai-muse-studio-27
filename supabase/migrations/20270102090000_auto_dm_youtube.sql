-- Auto DM: YouTube comment replies, and 30-day deletion that always runs.
--
-- YouTube has no comment webhooks, so the worker is also called on 5-minute
-- marks while a YouTube channel with an active rule is switched on.
--
-- Old data is now deleted here, in the database, every minute. Before, it was
-- only deleted when the app's worker happened to be called, so an idle app kept
-- stored comments and messages past 30 days. YouTube rows are fully deleted,
-- because YouTube's policy limits how long commenter data may be kept.
CREATE INDEX IF NOT EXISTS idx_dm_events_received ON public.dm_events (received_at);

CREATE OR REPLACE FUNCTION public.trigger_auto_dm_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _url text;
  _secret text;
BEGIN
  DELETE FROM public.dm_events WHERE received_at < now() - interval '30 days';
  DELETE FROM public.dm_sends s
    USING public.platform_connections c
    WHERE c.id = s.connection_id AND c.platform = 'youtube'
      AND s.created_at < now() - interval '30 days';

  IF NOT EXISTS (
    SELECT 1 FROM public.dm_sends WHERE status = 'queued' AND next_attempt_at <= now()
  ) AND NOT (
    extract(minute FROM now())::int % 5 = 0
    AND EXISTS (
      SELECT 1 FROM public.platform_connections c
      JOIN public.dm_rules r ON r.connection_id = c.id AND r.active
      WHERE c.platform = 'youtube' AND c.dm_enabled AND c.status = 'connected'
    )
  ) THEN
    RETURN NULL;
  END IF;
  SELECT decrypted_secret INTO _url FROM vault.decrypted_secrets WHERE name = 'publish_site_url';
  SELECT decrypted_secret INTO _secret FROM vault.decrypted_secrets WHERE name = 'publish_cron_secret';
  RETURN net.http_post(
    url := rtrim(_url, '/') || '/api/public/hooks/auto-dm',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', _secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.trigger_auto_dm_worker() FROM PUBLIC, anon, authenticated;
