-- Included by hq_portfolio.sql (psql -v with_reports=1); reuses its fixtures and helpers.
-- Covers 20261223160000_hq_reports: settings, the recipient allowlist, private-chat targeting,
-- idempotent delivery claims with retries, alert events and operational-issue counts.

-- defaults: everything off
select pg_temp.ok((select not (daily_enabled or alert_purchase or alert_fulfillment_failed or alert_payment_issue) from hq_report_settings), 'reports and alerts ship switched off');
select pg_temp.ok((select count(*) from hq_report_recipients) = 0, 'recipient allowlist ships empty');

-- non-admin cannot change settings or recipients
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000ff', 'authenticated');
set local role authenticated;
update hq_report_settings set daily_enabled = true;
reset role;
select pg_temp.ok((select not daily_enabled from hq_report_settings), 'non-admin cannot switch the daily report on (RLS)');
set local role authenticated;
do $$ begin insert into hq_report_recipients (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000ff'); raise exception 'FAIL non-admin added recipient';
exception when insufficient_privilege then raise notice 'PASS non-admin cannot add recipients'; end $$;
do $$ begin perform hq_claim_delivery('x', 'test', null, null, 'aaaaaaaa-0000-4000-8000-0000000000ff', 'x'); raise exception 'FAIL claim callable';
exception when insufficient_privilege then raise notice 'PASS signed-in users cannot write deliveries'; end $$;
reset role;

-- admin: can only allowlist admins
insert into user_roles (user_id, role) values ('aaaaaaaa-0000-4000-8000-00000000000b', 'admin');
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated');
set local role authenticated;
do $$ begin insert into hq_report_recipients (user_id) values ('aaaaaaaa-0000-4000-8000-0000000000ff'); raise exception 'FAIL non-admin recipient';
exception when insufficient_privilege then raise notice 'PASS a non-admin cannot be allowlisted'; end $$;
insert into hq_report_recipients (user_id, label) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'Owner'), ('aaaaaaaa-0000-4000-8000-00000000000b', 'Second admin');
update hq_report_settings set alert_purchase = true;
reset role;
select pg_temp.ok((select alerts_since is not null and alerts_since >= now() - interval '1 minute' from hq_report_settings), 'switching an alert on records alerts_since (no replay of old events)');

-- targets: linked private chats only, admins only
insert into telegram_links (telegram_user_id, user_id, telegram_username) values
  (111, 'aaaaaaaa-0000-4000-8000-00000000000a', 'owner'),
  (-100222, 'aaaaaaaa-0000-4000-8000-00000000000b', 'groupchat');
select pg_temp.as_user(null, 'service_role');
select pg_temp.ok((select count(*) = 1 and min(chat_id) = 111 from hq_report_targets('daily')), 'only the linked owner private chat is a target (group id ignored)');
delete from user_roles where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
select pg_temp.ok((select count(*) = 0 from hq_report_targets('daily')), 'removing the admin role stops financial messages immediately');
insert into user_roles (user_id, role) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'admin');
update hq_report_recipients set receives_alerts = false where user_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
select pg_temp.ok((select count(*) = 0 from hq_report_targets('alert')) and (select count(*) = 1 from hq_report_targets('daily')), 'per-recipient daily/alert switches');

-- idempotent claims
do $$
declare r1 int; r2 int; d uuid;
begin
  select count(*), max(id::text)::uuid into r1, d from hq_claim_delivery('daily:2026-12-20:a', 'daily', null, '2026-12-20', 'aaaaaaaa-0000-4000-8000-00000000000a', 'body');
  select count(*) into r2 from hq_claim_delivery('daily:2026-12-20:a', 'daily', null, '2026-12-20', 'aaaaaaaa-0000-4000-8000-00000000000a', 'body');
  perform pg_temp.ok(r1 = 1 and r2 = 0, 'a second run while the first is sending gets nothing');
  perform hq_finish_delivery(d, true, 999, null);
  select count(*) into r2 from hq_claim_delivery('daily:2026-12-20:a', 'daily', null, '2026-12-20', 'aaaaaaaa-0000-4000-8000-00000000000a', 'body');
  perform pg_temp.ok(r2 = 0, 'a sent report is never sent again (duplicate prevention)');
  -- failure -> retried until 3 attempts
  select max(id::text)::uuid into d from hq_claim_delivery('alert:x:a', 'alert', 'purchase', null, 'aaaaaaaa-0000-4000-8000-00000000000a', 'b');
  perform hq_finish_delivery(d, false, null, 'Telegram 500');
  perform pg_temp.ok((select count(*) = 1 from hq_claim_delivery('alert:x:a', 'alert', 'purchase', null, 'aaaaaaaa-0000-4000-8000-00000000000a', 'b')), 'failed delivery is retried (attempt 2)');
  perform hq_finish_delivery(d, false, null, 'Telegram 500');
  perform pg_temp.ok((select count(*) = 1 from hq_claim_delivery('alert:x:a', 'alert', 'purchase', null, 'aaaaaaaa-0000-4000-8000-00000000000a', 'b')), 'attempt 3');
  perform hq_finish_delivery(d, false, null, repeat('e', 500));
  perform pg_temp.ok((select count(*) = 0 from hq_claim_delivery('alert:x:a', 'alert', 'purchase', null, 'aaaaaaaa-0000-4000-8000-00000000000a', 'b')), 'gives up after 3 attempts');
  perform pg_temp.ok((select attempts = 3 and status = 'failed' and length(last_error) = 300 from hq_report_deliveries where id = d), 'failure recorded, error trimmed');
  perform pg_temp.ok((hq_ops_issues(current_date - 1, current_date + 1) ->> 'failed_report_deliveries')::int = 1, 'given-up delivery shows as an operational issue');
end $$;

-- alert events: live, real sales only, no customer fields
do $$
declare n int; cols text;
begin
  select count(*) into n from hq_alert_events('2026-12-20 00:00Z');
  -- live store sales on/after D1 (T-1, T-2, T-3, 2,500 bulk; T-4 refunded and imported/test excluded) + 2 app payments
  perform pg_temp.ok(n = 50, 'alert events are capped per run (50, oldest first)');
  select count(*) into n from hq_alert_events('2026-12-20 00:00Z', 200) e where e.title like 'Blueprint%' and e.event_id like 'pxs:%'
     and e.event_id in (select 'pxs:' || id from pxs_transactions where payment_env = 'test' or kind = 'imported');
  perform pg_temp.ok(n = 0, 'no alerts for test or imported payments');
  perform pg_temp.ok((select count(*) from hq_alert_events('2026-12-20 00:00Z', 200) where alert_type = 'payment_issue' and title like '%failed%') = 2, 'failed store + app payments raise payment issues');
  select string_agg(column_name, ',') into cols from (select (jsonb_each(to_jsonb(e))).key as column_name from hq_alert_events('2026-12-20 00:00Z', 1) e) k;
  perform pg_temp.ok(cols !~ '(email|phone|customer|token|url)', 'alert rows carry no customer or link fields');
end $$;
select pg_temp.ok((hq_ops_issues('2026-12-20', '2026-12-20') ->> 'failed_store_payments')::int = 1, 'ops issues: one failed live store payment on D1');
