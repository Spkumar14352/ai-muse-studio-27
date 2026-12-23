-- Regression test for 20261223150000_hq_portfolio (and 20261223160000_hq_reports when present).
-- Plain SQL asserts; any failure raises. Runs in one transaction and rolls back.
-- LOCAL / branch database only, never production:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/hq_portfolio.sql
-- Days used: D1 = 2026-12-20, D2 = 2026-12-21 (Asia/Kolkata), D3 = 2026-12-22 (bulk data).
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.ok(c boolean, label text) returns void language plpgsql as $$
begin if c is not true then raise exception 'FAIL: %', label; end if; raise notice 'PASS %', label; end $$;
create or replace function pg_temp.as_user(uid uuid, role text) returns void language plpgsql as $$
begin perform set_config('test.uid', coalesce(uid::text, ''), true); perform set_config('test.role', role, true); end $$;
create or replace function pg_temp.biz(j jsonb, id text) returns jsonb language sql as $$
  select e from jsonb_array_elements(j -> 'businesses') e where e ->> 'id' = id $$;

alter table pxs_transactions disable trigger pxs_tx_before_write;   -- keep the fixture timestamps as written

-- ---------------------------------------------------------------- fixtures
insert into user_roles (user_id, role) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'admin');
insert into pxs_products (id, slug, name, price_paise) values
  ('b0000000-0000-4000-8000-000000000001', 'bp', 'Blueprint', 49900),
  ('b0000000-0000-4000-8000-000000000002', 'kit', 'Template Kit', 19900);
insert into pxs_orders (id, order_no, product_id, product_name, email, total_paise, payment_env) values
  ('c0000000-0000-4000-8000-000000000001', 'T-1', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'x@example.com', 69800, 'live'),
  ('c0000000-0000-4000-8000-000000000002', 'T-2', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'x@example.com', 49900, 'live'),
  ('c0000000-0000-4000-8000-000000000003', 'T-3', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'x@example.com', 49900, 'live'),
  ('c0000000-0000-4000-8000-000000000004', 'T-4', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'x@example.com', 49900, 'live'),
  ('c0000000-0000-4000-8000-000000000005', 'T-TEST', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'x@example.com', 69800, 'test');
insert into pxs_order_items (order_id, product_id, kind, product_name, price_paise) values
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'main', 'Blueprint', 49900),
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'bump', 'Template Kit', 19900),
  ('c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', 'main', 'Blueprint', 49900),
  ('c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000002', 'bump', 'Template Kit', 19900);
insert into pxs_transactions (order_id, product_id, product_name, kind, amount_paise, razorpay_payment_id, status, fee_paise, paid_at, created_at, updated_at, payment_env) values
  -- D1 10:00 IST: Blueprint + Kit, fee known
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 69800, 'pay_T1', 'success', 1648, '2026-12-20 04:30Z', '2026-12-20 04:30Z', '2026-12-20 04:30Z', 'live'),
  -- D1 23:50 IST = 18:20 UTC (same IST day)
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 49900, 'pay_T2', 'success', null, '2026-12-20 18:20Z', '2026-12-20 18:20Z', '2026-12-20 18:20Z', 'live'),
  -- D2 00:10 IST = D1 18:40 UTC (next IST day)
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 49900, 'pay_T3', 'success', 1180, '2026-12-20 18:40Z', '2026-12-20 18:40Z', '2026-12-20 18:40Z', 'live'),
  -- D1 sale, fully refunded on D2 without a refund record (older orders)
  ('c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 49900, 'pay_T4', 'refunded', 1180, '2026-12-20 06:00Z', '2026-12-20 06:00Z', '2026-12-21 06:00Z', 'live'),
  -- D1 test order: must never count as live
  ('c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 69800, 'pay_TTEST', 'success', null, '2026-12-20 05:00Z', '2026-12-20 05:00Z', '2026-12-20 05:00Z', 'test'),
  -- D1 imported Razorpay payment that ALSO appears as a CreatorFlowAI payment (same payment id)
  (null, null, 'Razorpay payment', 'imported', 65500, 'pay_DUP', 'success', null, '2026-12-20 07:00Z', '2026-12-20 07:00Z', '2026-12-20 07:00Z', 'live'),
  -- D1 failed payment: never revenue
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 49900, null, 'failed', null, null, '2026-12-20 08:00Z', '2026-12-20 08:00Z', 'live');
-- D2: the Kit (one item) refunded from order T-1
insert into pxs_refunds (razorpay_refund_id, razorpay_payment_id, order_id, amount_paise, outcome, item_id, payment_env, created_at)
  select 'rfnd_K1', 'pay_T1', 'c0000000-0000-4000-8000-000000000001', 19900, 'item', i.id, 'live', '2026-12-21 05:00Z'
    from pxs_order_items i where i.order_id = 'c0000000-0000-4000-8000-000000000001' and i.kind = 'bump';

insert into payments (razorpay_payment_id, pack_id, currency, status, amount_inr_paise, receipt_number, created_at) values
  ('pay_CF1', 'plan_creator_monthly', 'INR', 'success', 159900, 'R-1', '2026-12-20 09:00Z'),
  ('pay_DUP', 'pack_250', 'INR', 'success', 65500, 'R-2', '2026-12-20 07:00Z'),
  (null, 'pack_5000', 'INR', 'pending', 499900, 'R-3', '2026-12-20 09:30Z'),
  ('pay_CF4', 'pack_250', 'INR', 'failed', 65500, 'R-4', '2026-12-20 09:40Z');
insert into subscriptions (plan_name, plan_type, status, started_at) values
  ('Creator', 'monthly', 'active', '2026-12-20 09:00Z'), ('Free', 'free', 'active', '2026-12-20 09:00Z');
insert into credit_ledger (action, credits_charged, credits_refunded, status, created_at) values ('image', 100, 0, 'charged', '2026-12-20 10:00Z');
insert into fx_rates (base_currency, quote_currency, rate) values ('USD', 'INR', 85);

-- registry: a third business with an external sale
insert into hq_businesses (id, name, kind, sort_order) values ('kids-learning', 'Little Minds Learn', 'external', 30);
insert into hq_revenue_sources (id, business_id, label, kind, priority) values ('external:gumroad', 'kids-learning', 'Gumroad', 'external', 50);
insert into hq_external_transactions (source_id, external_ref, kind, revenue_type, occurred_at, product_name, amount_paise, fee_paise) values
  ('external:gumroad', 'G-1', 'sale', 'one_time', '2026-12-20 10:00Z', 'Worksheets', 29900, 2990);
insert into hq_costs (business_id, cost_date, category, amount_paise, vendor) values ('prodx-digital', '2026-12-20', 'advertising', 50000, 'Meta');

-- ---------------------------------------------------------------- access
select pg_temp.as_user(null, 'anon');
do $$ begin perform hq_portfolio('2026-12-20', '2026-12-20'); raise exception 'FAIL anon allowed'; exception when insufficient_privilege then raise notice 'PASS anon refused'; end $$;
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-0000000000ff', 'authenticated');
do $$ begin perform hq_portfolio('2026-12-20', '2026-12-20'); raise exception 'FAIL non-admin allowed'; exception when insufficient_privilege then raise notice 'PASS signed-in non-admin refused'; end $$;
set local role authenticated;
do $$ begin perform 1 from hq_ledger limit 1; raise exception 'FAIL ledger view readable'; exception when insufficient_privilege then raise notice 'PASS ledger view not readable directly'; end $$;
select pg_temp.ok((select count(*) from hq_costs) = 0, 'non-admin sees no costs (RLS)');
do $$ begin insert into hq_costs (cost_date, category, amount_paise) values ('2026-12-20', 'other', 1); raise exception 'FAIL non-admin insert'; exception when insufficient_privilege then raise notice 'PASS non-admin cannot add costs'; end $$;
reset role;
select pg_temp.as_user(null, 'service_role');
select pg_temp.ok((hq_portfolio('2026-12-20', '2026-12-20') ->> 'env') = 'live', 'service role (scheduled report) allowed');
select pg_temp.as_user('aaaaaaaa-0000-4000-8000-00000000000a', 'authenticated');
set local role authenticated;
select pg_temp.ok((select count(*) from hq_costs) = 1, 'admin reads costs (RLS)');
reset role;

-- ---------------------------------------------------------------- D1 live
do $$
declare j jsonb := hq_portfolio('2026-12-20', '2026-12-20'); p jsonb; c jsonb; k jsonb;
begin
  p := pg_temp.biz(j, 'prodx-digital'); c := pg_temp.biz(j, 'creatorflow'); k := pg_temp.biz(j, 'kids-learning');
  -- store: T-1 698 + T-2 499 + T-4 499 + imported pay_DUP 655 (store wins the duplicate)
  perform pg_temp.ok((p #>> '{revenue,gross_paise}')::int = 69800 + 49900 + 49900 + 65500, 'D1 store gross = 698 + 499 + 499 + 655');
  perform pg_temp.ok((p #>> '{revenue,addon_paise}')::int = 19900, 'D1 add-on revenue split out of the combined payment');
  perform pg_temp.ok((p #>> '{revenue,one_time_paise}')::int = 49900 * 3 + 65500, 'D1 one-time product revenue');
  perform pg_temp.ok((p #>> '{orders,paid}')::int = 4 and (p #>> '{orders,with_addon}')::int = 1, 'D1 paid orders counted once per order (items do not double count)');
  perform pg_temp.ok((p #>> '{revenue,refunds_paise}')::int = 0, 'D1 has no refunds (both refunds are dated D2)');
  perform pg_temp.ok((p #>> '{payment_fees,paise}')::int = 1648 + 1180 and p #>> '{payment_fees,status}' = 'partial', 'fees: known fees summed, status partial (some payments have none)');
  perform pg_temp.ok(p #>> '{discounts,status}' = 'not_tracked' and p #> '{discounts,paise}' = 'null'::jsonb, 'discounts shown as not tracked, not zero');
  perform pg_temp.ok((p #>> '{advertising,paise}')::int = 50000 and p #>> '{advertising,status}' = 'ok', 'ad spend entered for the store');
  perform pg_temp.ok((pg_temp.biz(hq_portfolio('2026-12-20', '2026-12-21'), 'prodx-digital') #>> '{advertising,status}') = 'partial', 'ad spend entered for 1 of 2 days: partial');
  perform pg_temp.ok(c #>> '{advertising,status}' = 'not_entered' and c #> '{advertising,paise}' = 'null'::jsonb, 'no ad spend entered for CreatorFlowAI: not_entered, not zero');
  -- CreatorFlowAI: plan 1599 + pack 655, but pack pay_DUP is the store's duplicate -> only 1599
  perform pg_temp.ok((c #>> '{revenue,gross_paise}')::int = 159900 and (c #>> '{revenue,subscription_paise}')::int = 159900 and (c #>> '{revenue,credits_paise}')::int = 0,
    'CreatorFlowAI: subscription 1599, duplicate pack payment suppressed');
  perform pg_temp.ok((c #>> '{orders,subscription_payments}')::int = 1 and (c #>> '{orders,paid}')::int = 0, 'subscription payments counted apart from one-time sales');
  perform pg_temp.ok(c #>> '{payment_fees,status}' = 'not_tracked', 'CreatorFlowAI fees: not tracked');
  perform pg_temp.ok(c #>> '{ai_usage,status}' = 'estimated' and (c #>> '{ai_usage,paise}')::numeric = round(100 * 0.0054 * 85 * 100), 'AI usage estimated from credits consumed');
  perform pg_temp.ok((k #>> '{revenue,gross_paise}')::int = 29900 and (k #>> '{payment_fees,paise}')::int = 2990, 'registered external business: sale and fee');
  perform pg_temp.ok((j ->> 'duplicates_suppressed')::int = 1, 'one duplicate payment suppressed');
  perform pg_temp.ok((j #>> '{totals,gross_paise}')::int = 69800 + 49900 + 49900 + 65500 + 159900 + 29900, 'portfolio total = sum of businesses, no double counting');
  perform pg_temp.ok((j #>> '{subscriptions,active_by_plan,0,count}')::int = 1 and (j #>> '{subscriptions,new_in_period}')::int = 1, 'subscription metrics: 1 active paid plan, free plans excluded');
  perform pg_temp.ok(j #>> '{subscriptions,mrr,status}' = 'not_tracked', 'MRR shown as not tracked');
  perform pg_temp.ok(j #>> '{shared_costs,status}' = 'not_entered' and j #> '{shared_costs,paise}' = 'null'::jsonb, 'no shared costs entered: not_entered, not zero');
  perform pg_temp.ok(p #>> '{other_costs,status}' = 'not_entered', 'other costs not entered');
end $$;

-- totals reconcile with the payment tables themselves
do $$
declare j jsonb := hq_portfolio('2026-12-20', '2026-12-20'); direct bigint;
begin
  select (select coalesce(sum(amount_paise), 0) from pxs_transactions where status in ('success', 'refunded') and payment_env = 'live'
            and (coalesce(paid_at, created_at) at time zone 'Asia/Kolkata')::date = '2026-12-20')
       + (select coalesce(sum(amount_inr_paise), 0) from payments where status = 'success'
            and (created_at at time zone 'Asia/Kolkata')::date = '2026-12-20'
            and razorpay_payment_id not in (select razorpay_payment_id from pxs_transactions where razorpay_payment_id is not null))
       + (select coalesce(sum(amount_paise), 0) from hq_external_transactions where kind = 'sale')
    into direct;
  perform pg_temp.ok((j #>> '{totals,gross_paise}')::bigint = direct, 'D1 gross equals the captured payments in the source tables');
end $$;

-- ---------------------------------------------------------------- D2 live: timezone boundary and refunds
do $$
declare j jsonb := hq_portfolio('2026-12-21', '2026-12-21'); p jsonb;
begin
  p := pg_temp.biz(j, 'prodx-digital');
  perform pg_temp.ok((p #>> '{revenue,gross_paise}')::int = 49900, '00:10 IST payment belongs to the next IST day');
  perform pg_temp.ok((p #>> '{revenue,refunds_paise}')::int = 19900 + 49900, 'D2 refunds: Kit item refund + full refund without a record');
  perform pg_temp.ok((p #>> '{revenue,addon_refunds_paise}')::int = 19900, 'partial refund attributed to the add-on');
  perform pg_temp.ok((p #>> '{revenue,net_paise}')::int = 49900 - 19900 - 49900, 'net can go negative on a refund day');
  perform pg_temp.ok(p #>> '{revenue,refund_dates}' = 'estimated', 'refund date without a record is flagged as estimated');
  perform pg_temp.ok((p #>> '{advertising,status}') = 'not_entered', 'no ad spend entered for D2: not_entered');
end $$;

-- ---------------------------------------------------------------- test mode
do $$
declare j jsonb := hq_portfolio('2026-12-20', '2026-12-20', 'test'); p jsonb;
begin
  p := pg_temp.biz(j, 'prodx-digital');
  perform pg_temp.ok((p #>> '{revenue,gross_paise}')::int = 69800 and (p #>> '{revenue,addon_paise}')::int = 19900, 'test view shows only the test order');
  perform pg_temp.ok((pg_temp.biz(j, 'creatorflow') #>> '{revenue,gross_paise}')::int = 0, 'no CreatorFlowAI test payments');
  perform pg_temp.ok(p #>> '{advertising,status}' = 'not_applicable', 'costs not applicable to test data');
end $$;

-- ---------------------------------------------------------------- filters
do $$
declare j jsonb := hq_portfolio('2026-12-20', '2026-12-21', 'live', 'prodx-digital', 'b0000000-0000-4000-8000-000000000002');
begin
  perform pg_temp.ok(jsonb_array_length(j -> 'businesses') = 1, 'business filter returns one business');
  perform pg_temp.ok((j #>> '{totals,gross_paise}')::int = 19900 and (j #>> '{totals,refunds_paise}')::int = 19900, 'product filter: Kit sold and refunded');
  perform pg_temp.ok(j -> 'subscriptions' = 'null'::jsonb, 'subscription block hidden when another business is selected');
end $$;
do $$ begin perform hq_portfolio('2026-12-21', '2026-12-20'); raise exception 'FAIL bad period'; exception when invalid_parameter_value then raise notice 'PASS reversed period refused'; end $$;
do $$ begin perform hq_portfolio('2026-12-20', '2026-12-20', 'both'); raise exception 'FAIL bad env'; exception when invalid_parameter_value then raise notice 'PASS unknown env refused'; end $$;

-- ---------------------------------------------------------------- daily series
do $$
declare d jsonb := hq_daily('2026-12-20', '2026-12-21', 'live', 'prodx-digital');
begin
  perform pg_temp.ok(jsonb_array_length(d) = 2 and d #>> '{0,date}' = '2026-12-20' and d #>> '{0,business_id}' = 'prodx-digital', 'one row per IST day, plain dates');
  perform pg_temp.ok((d #>> '{0,gross_paise}')::int = 69800 + 49900 + 49900 + 65500 and (d #>> '{1,net_paise}')::int = 49900 - 69800, 'daily series matches the period totals');
end $$;

-- ---------------------------------------------------------------- volume: 2,500 transactions on D3, paged
insert into pxs_orders (id, order_no, product_id, product_name, email, total_paise, payment_env)
  select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'BULK-' || g, 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'b@example.com', 49900, 'live'
    from generate_series(1, 2500) g;
insert into pxs_transactions (order_id, product_id, product_name, kind, amount_paise, razorpay_payment_id, status, fee_paise, paid_at, created_at, updated_at, payment_env)
  select ('d0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'b0000000-0000-4000-8000-000000000001', 'Blueprint', 'full', 49900, 'pay_BULK' || g, 'success', 1180,
         '2026-12-22 00:00Z'::timestamptz + (g || ' seconds')::interval, now(), now(), 'live'
    from generate_series(1, 2500) g;
do $$
declare page jsonb; cur_at timestamptz; cur_key text; n int := 0; total bigint := 0; seen int; t0 timestamptz := clock_timestamp(); keys text[] := '{}';
begin
  loop
    page := hq_ledger_page('2026-12-22', '2026-12-22', 'live', 'prodx-digital', null, 'sale', 500, cur_at, cur_key);
    n := n + jsonb_array_length(page -> 'rows');
    total := total + (select coalesce(sum((e ->> 'amount_paise')::bigint), 0) from jsonb_array_elements(page -> 'rows') e);
    keys := keys || (select array_agg(e ->> 'row_key') from jsonb_array_elements(page -> 'rows') e);
    exit when page -> 'next_cursor' = 'null'::jsonb or page -> 'next_cursor' is null;
    cur_at := (page #>> '{next_cursor,at}')::timestamptz; cur_key := page #>> '{next_cursor,key}';
  end loop;
  select count(distinct k) into seen from unnest(keys) k;
  perform pg_temp.ok(n = 2500 and seen = 2500, '2,500 sales paged in 500s: every row once, none repeated');
  perform pg_temp.ok(total = (hq_portfolio('2026-12-22', '2026-12-22') #>> '{totals,gross_paise}')::bigint, 'paged ledger sum equals the portfolio total');
  perform pg_temp.ok((pg_temp.biz(hq_portfolio('2026-12-22', '2026-12-22'), 'prodx-digital') #>> '{payment_fees,status}') = 'ok', 'all fees known on D3: status ok');
  raise notice 'INFO 5 pages + totals in % ms', round(extract(epoch from clock_timestamp() - t0) * 1000);
end $$;
do $$
declare t0 timestamptz := clock_timestamp(); j jsonb;
begin
  j := hq_portfolio('2026-11-01', '2026-12-31');
  perform pg_temp.ok((j #>> '{totals,paid_orders}')::int >= 2504, 'two-month portfolio over 2,500+ transactions');
  raise notice 'INFO portfolio over 2 months: % ms', round(extract(epoch from clock_timestamp() - t0) * 1000);
end $$;

\if :{?with_reports}
\ir hq_reports.sql
\endif
rollback;
