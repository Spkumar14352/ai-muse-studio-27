-- HQ Phase 2: consolidated daily Telegram report + purchase/fulfillment/payment alerts.
-- Additive and safe to run twice. Run AFTER 20261223150000_hq_portfolio.sql.
-- Everything ships OFF: the daily report, every alert type and the recipient list start disabled/empty.
-- Reuses the existing bot (agent_settings), Telegram links (telegram_links) and the existing
-- 08:10 IST pg_cron job "agents-scheduler". No new bot, no new schedule in this file.
-- The optional 5-minute alerts schedule is a separate file (20261223170000_hq_alerts_cron.sql)
-- that is applied only after the owner approves alerts.

-- 1. Settings (one row) ---------------------------------------------------------------------------
create table if not exists public.hq_report_settings (
  id                        integer primary key default 1 check (id = 1),
  daily_enabled             boolean not null default false,
  send_time                 time    not null default '08:10',     -- Asia/Kolkata; earliest time the daily report may go out
  timezone                  text    not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  alert_purchase            boolean not null default false,
  alert_fulfillment_failed  boolean not null default false,
  alert_payment_issue       boolean not null default false,
  alerts_since              timestamptz,                         -- events before this are never alerted (set when an alert is first switched on)
  updated_at                timestamptz not null default now(),
  updated_by                uuid default auth.uid()
);
insert into public.hq_report_settings (id) values (1) on conflict (id) do nothing;

create or replace function public.hq_report_settings_touch() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if (new.alert_purchase or new.alert_fulfillment_failed or new.alert_payment_issue)
     and not (coalesce(old.alert_purchase, false) or coalesce(old.alert_fulfillment_failed, false) or coalesce(old.alert_payment_issue, false)) then
    new.alerts_since := now();   -- switching alerts on never replays old events
  end if;
  return new;
end $$;
drop trigger if exists hq_report_settings_touch on public.hq_report_settings;
create trigger hq_report_settings_touch before update on public.hq_report_settings
  for each row execute function public.hq_report_settings_touch();

-- 2. Recipients: an explicit allowlist. A person must ALSO be an admin and have linked Telegram
--    (telegram_links, /link CODE in a private chat with the bot) at send time, or they get nothing.
create table if not exists public.hq_report_recipients (
  user_id          uuid primary key,
  label            text,
  receives_daily   boolean not null default true,
  receives_alerts  boolean not null default true,
  active           boolean not null default true,
  added_by         uuid default auth.uid(),
  created_at       timestamptz not null default now()
);

-- 3. Deliveries: one row per message per recipient; idempotency_key makes a second send impossible.
create table if not exists public.hq_report_deliveries (
  id                   uuid primary key default gen_random_uuid(),
  kind                 text not null check (kind in ('daily', 'alert', 'test')),
  alert_type           text check (alert_type in ('purchase', 'fulfillment_failed', 'payment_issue')),
  report_date          date,
  idempotency_key      text not null unique,
  recipient_user_id    uuid not null,
  status               text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'skipped')),
  attempts             integer not null default 0,
  last_error           text,            -- sanitized: never contains the bot token
  telegram_message_id  bigint,
  body                 text,            -- the exact text sent: no customer PII, no links, no tokens
  trigger              text not null default 'schedule',   -- schedule | manual | test | retry
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  sent_at              timestamptz
);
create index if not exists hq_report_deliveries_created on public.hq_report_deliveries (created_at desc);
create index if not exists hq_report_deliveries_retry on public.hq_report_deliveries (status, attempts) where status = 'failed';

-- 4. RLS: admins manage settings and recipients and read history from HQ; deliveries are written only
--    by the server (service role) through the functions below.
alter table public.hq_report_settings   enable row level security;
alter table public.hq_report_recipients enable row level security;
alter table public.hq_report_deliveries enable row level security;
revoke all on public.hq_report_settings, public.hq_report_recipients, public.hq_report_deliveries from anon;
revoke insert, update, delete on public.hq_report_deliveries from authenticated;
revoke insert, delete on public.hq_report_settings from authenticated;
grant select, update on public.hq_report_settings to authenticated;
grant select, insert, update, delete on public.hq_report_recipients to authenticated;
grant select on public.hq_report_deliveries to authenticated;
grant all on public.hq_report_settings, public.hq_report_recipients, public.hq_report_deliveries to service_role;

drop policy if exists "hq admin all" on public.hq_report_settings;
create policy "hq admin all" on public.hq_report_settings for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role)) with check (public.has_role(auth.uid(), 'admin'::public.app_role));
drop policy if exists "hq admin all" on public.hq_report_recipients;
create policy "hq admin all" on public.hq_report_recipients for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role))
  with check (public.has_role(auth.uid(), 'admin'::public.app_role) and public.has_role(user_id, 'admin'::public.app_role));
drop policy if exists "hq admin read" on public.hq_report_deliveries;
create policy "hq admin read" on public.hq_report_deliveries for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

-- 5. Who may receive financial messages right now: allowlisted + active + admin + linked Telegram.
--    Returns the private chat id (a Telegram user id is always a private chat). Service role only.
create or replace function public.hq_report_targets(p_kind text)
returns table (user_id uuid, chat_id bigint, label text)
language sql stable security definer set search_path = public as $$
  select r.user_id, l.telegram_user_id, r.label
    from hq_report_recipients r
    join telegram_links l on l.user_id = r.user_id
   where r.active
     and public.has_role(r.user_id, 'admin'::public.app_role)
     and l.telegram_user_id > 0                       -- user ids are positive; group/channel ids are negative
     and case p_kind when 'daily' then r.receives_daily when 'alert' then r.receives_alerts else true end
$$;

-- Admins in HQ see who is allowlisted and whether their Telegram is linked, but never the chat id.
create or replace function public.hq_report_recipient_status()
returns table (user_id uuid, label text, email text, active boolean, receives_daily boolean, receives_alerts boolean,
               is_admin boolean, telegram_linked boolean, telegram_username text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hq_assert_access();
  return query
  select r.user_id, r.label, u.email::text, r.active, r.receives_daily, r.receives_alerts,
         public.has_role(r.user_id, 'admin'::public.app_role),
         exists (select 1 from telegram_links l where l.user_id = r.user_id and l.telegram_user_id > 0),
         (select l.telegram_username from telegram_links l where l.user_id = r.user_id limit 1)
    from hq_report_recipients r left join auth.users u on u.id = r.user_id
   order by r.created_at;
end $$;

-- Admins eligible to be added (HQ's "add recipient" list): admin role only.
create or replace function public.hq_report_admin_candidates()
returns table (user_id uuid, email text, telegram_linked boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hq_assert_access();
  return query
  select ur.user_id, u.email::text, exists (select 1 from telegram_links l where l.user_id = ur.user_id and l.telegram_user_id > 0)
    from user_roles ur left join auth.users u on u.id = ur.user_id
   where ur.role = 'admin'::public.app_role
   order by u.email;
end $$;

-- 6. Claim a delivery slot atomically. Returns the row to send, or nothing when it was already sent,
--    is being sent right now by another run (< 10 min), or has used up its 3 attempts.
create or replace function public.hq_claim_delivery(p_key text, p_kind text, p_alert_type text, p_report_date date,
                                                    p_user uuid, p_body text, p_trigger text default 'schedule')
returns setof public.hq_report_deliveries
language plpgsql security definer set search_path = public as $$
declare d public.hq_report_deliveries;
begin
  insert into hq_report_deliveries (kind, alert_type, report_date, idempotency_key, recipient_user_id, status, attempts, body, trigger)
  values (p_kind, p_alert_type, p_report_date, p_key, p_user, 'sending', 1, p_body, coalesce(p_trigger, 'schedule'))
  on conflict (idempotency_key) do nothing
  returning * into d;
  if found then return next d; return; end if;

  update hq_report_deliveries
     set status = 'sending', attempts = attempts + 1, body = p_body, updated_at = now(), trigger = coalesce(p_trigger, trigger)
   where idempotency_key = p_key
     and attempts < 3
     and (status = 'failed' or (status = 'sending' and updated_at < now() - interval '10 minutes'))
  returning * into d;
  if found then return next d; end if;
end $$;

create or replace function public.hq_finish_delivery(p_id uuid, p_ok boolean, p_message_id bigint, p_error text)
returns void language sql security definer set search_path = public as $$
  update hq_report_deliveries
     set status = case when p_ok then 'sent' else 'failed' end,
         telegram_message_id = case when p_ok then p_message_id else telegram_message_id end,
         last_error = case when p_ok then null else left(p_error, 300) end,
         sent_at = case when p_ok then now() else sent_at end,
         updated_at = now()
   where id = p_id
$$;

revoke all on function public.hq_report_targets(text), public.hq_claim_delivery(text, text, text, date, uuid, text, text),
                       public.hq_finish_delivery(uuid, boolean, bigint, text) from public, anon, authenticated;
grant execute on function public.hq_report_targets(text), public.hq_claim_delivery(text, text, text, date, uuid, text, text),
                          public.hq_finish_delivery(uuid, boolean, bigint, text) to service_role;
revoke all on function public.hq_report_recipient_status(), public.hq_report_admin_candidates() from public, anon;
grant execute on function public.hq_report_recipient_status(), public.hq_report_admin_candidates() to authenticated, service_role;

-- 7. Operational issues for a period (counts only, no customer data). Used by the daily report
--    and the HQ Reports page.
create or replace function public.hq_ops_issues(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a timestamptz := (p_from::timestamp at time zone 'Asia/Kolkata');
        b timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Kolkata');
begin
  perform public.hq_assert_access();
  return jsonb_build_object(
    'failed_store_payments', (select count(*) from pxs_transactions where status = 'failed' and payment_env = 'live' and created_at >= a and created_at < b),
    'failed_fulfillment_items', (select count(*) from pxs_order_items i join pxs_orders o on o.id = i.order_id
                                  where i.fulfillment_status = 'failed' and o.payment_env = 'live' and o.created_at >= a and o.created_at < b),
    'undelivered_paid_items', (select count(*) from pxs_order_items i join pxs_orders o on o.id = i.order_id
                                where i.fulfillment_status = 'pending' and i.status = 'active' and o.status = 'paid'
                                  and o.payment_env = 'live' and o.created_at < b - interval '1 hour'),
    'failed_delivery_emails', (select count(*) from pxs_orders where email_status = 'failed' and payment_env = 'live' and created_at >= a and created_at < b),
    'refunds_needing_review', (select count(*) from pxs_refunds where outcome = 'review' and payment_env = 'live' and created_at >= a and created_at < b),
    'failed_app_payments', (select count(*) from payments where status = 'failed' and created_at >= a and created_at < b),
    'webhook_errors', (select count(*) from razorpay_webhook_events where (signature_verified is false or http_status >= 400) and created_at >= a and created_at < b),
    'subscription_payment_issues', (select count(*) from subscriptions where payment_issue is not null and status <> 'cancelled'),
    'failed_report_deliveries', (select count(*) from hq_report_deliveries where status = 'failed' and attempts >= 3 and created_at >= a - interval '1 day' and created_at < b + interval '1 day')
  );
end $$;
revoke all on function public.hq_ops_issues(date, date) from public, anon;
grant execute on function public.hq_ops_issues(date, date) to authenticated, service_role;

-- 8. New events for alerts since a time (no PII: product names, amounts, order numbers only).
create or replace function public.hq_alert_events(p_since timestamptz, p_limit integer default 50)
returns table (alert_type text, event_id text, occurred_at timestamptz, business text, title text, amount_paise bigint, detail text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hq_assert_access();
  return query
  select * from (
    select 'purchase'::text, 'pxs:' || t.id::text, coalesce(t.paid_at, t.created_at), 'ProdX Digital'::text,
           coalesce(t.product_name, 'Store payment'), t.amount_paise::bigint,
           case when (select count(*) from pxs_order_items i where i.order_id = t.order_id and i.kind = 'bump' and i.status = 'active') > 0
                then 'with add-on' else null end || coalesce(' · ' || o.order_no, '')
      from pxs_transactions t left join pxs_orders o on o.id = t.order_id
     where t.status = 'success' and t.payment_env = 'live' and t.kind <> 'imported' and coalesce(t.paid_at, t.created_at) >= p_since
    union all
    select 'purchase', 'cf:' || p.id::text, p.created_at, 'CreatorFlowAI',
           case when p.pack_id like 'plan\_%' then 'Subscription ' || replace(substr(p.pack_id, 6), '_', ' ') else 'Credit pack ' || coalesce(p.pack_id, '') end,
           coalesce(p.amount_inr_paise, case when p.currency = 'INR' then p.amount_cents end)::bigint, null
      from payments p
     where p.status in ('success', 'paid', 'captured') and coalesce(p.metadata ->> 'env', 'live') <> 'test' and p.created_at >= p_since
    union all
    select 'fulfillment_failed', 'item:' || i.id::text, coalesce(i.fulfilled_at, o.updated_at, o.created_at), 'ProdX Digital',
           i.product_name, i.price_paise::bigint, coalesce(o.order_no, '') || ' · delivery failed'
      from pxs_order_items i join pxs_orders o on o.id = i.order_id
     where i.fulfillment_status = 'failed' and o.payment_env = 'live' and o.updated_at >= p_since
    union all
    select 'fulfillment_failed', 'email:' || o.id::text, o.updated_at, 'ProdX Digital',
           o.product_name, o.paid_paise::bigint, coalesce(o.order_no, '') || ' · delivery email failed'
      from pxs_orders o
     where o.email_status = 'failed' and o.payment_env = 'live' and o.updated_at >= p_since
    union all
    select 'payment_issue', 'pxsfail:' || t.id::text, t.created_at, 'ProdX Digital',
           coalesce(t.product_name, 'Store payment') || ' payment failed', t.amount_paise::bigint, null
      from pxs_transactions t
     where t.status = 'failed' and t.payment_env = 'live' and t.created_at >= p_since
    union all
    select 'payment_issue', 'refund:' || r.id::text, r.created_at, 'ProdX Digital',
           'Refund needs review', r.amount_paise::bigint, null
      from pxs_refunds r
     where r.outcome = 'review' and r.payment_env = 'live' and r.created_at >= p_since
    union all
    select 'payment_issue', 'cffail:' || p.id::text, p.created_at, 'CreatorFlowAI',
           'Payment failed (' || coalesce(p.pack_id, '?') || ')', coalesce(p.amount_inr_paise, 0)::bigint, null
      from payments p
     where p.status = 'failed' and p.created_at >= p_since
    union all
    select 'payment_issue', 'webhook:' || w.id::text, w.created_at, 'CreatorFlowAI',
           'Razorpay webhook ' || case when w.signature_verified is false then 'signature rejected' else 'error ' || coalesce(w.http_status::text, '') end,
           null::bigint, w.event_type
      from razorpay_webhook_events w
     where (w.signature_verified is false or w.http_status >= 400) and w.created_at >= p_since
  ) e
  order by 3
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;
revoke all on function public.hq_alert_events(timestamptz, integer) from public, anon;
grant execute on function public.hq_alert_events(timestamptz, integer) to authenticated, service_role;
