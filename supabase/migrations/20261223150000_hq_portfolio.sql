-- ProdX HQ: portfolio registry and shared server-side financial aggregation.
--
-- Additive only: new tables, one view and functions. Nothing existing is altered or deleted.
-- Safe to run twice.
--
--   hq_businesses             registry of businesses (ProdX Digital, CreatorFlowAI, future ones)
--   hq_revenue_sources        which business each revenue stream belongs to, and which source wins
--                             when the same payment appears in two places (lower priority wins)
--   hq_product_business       optional: a store product that belongs to another business
--   hq_external_transactions  sales/refunds from future external commerce integrations (imports)
--   hq_costs                  costs entered by the owner or integrations (advertising, software, ...)
--   hq_ledger (view)          one row per sale / refund / fee across every source, de-duplicated
--   hq_portfolio()            totals per business for a period (IST days), live or test
--   hq_ledger_page()          the ledger rows, keyset-paginated
--   hq_daily()                net revenue per IST day per business
--
-- Every number the functions return carries a status: "ok", "estimated", "partial", "not_entered" or
-- "not_tracked". "not_entered"/"not_tracked" are never reported as zero.
-- Access: HQ admins (has_role admin) and the service role (scheduled reports). Nobody else.

-- ---------------------------------------------------------------- registry
create table if not exists public.hq_businesses (
  id          text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  name        text not null check (length(name) between 1 and 80),
  kind        text not null default 'digital_products' check (kind in ('digital_products', 'saas', 'external', 'other')),
  status      text not null default 'active' check (status in ('active', 'paused', 'archived')),
  sort_order  integer not null default 100,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
insert into public.hq_businesses (id, name, kind, sort_order) values
  ('prodx-digital', 'ProdX Digital', 'digital_products', 10),
  ('creatorflow', 'CreatorFlowAI', 'saas', 20)
on conflict (id) do nothing;

create table if not exists public.hq_revenue_sources (
  id           text primary key check (id ~ '^[a-z0-9][a-z0-9_:-]{1,60}$'),
  business_id  text not null references public.hq_businesses(id),
  label        text not null,
  kind         text not null check (kind in ('pxs', 'creatorflow', 'external')),
  priority     integer not null default 100,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
insert into public.hq_revenue_sources (id, business_id, label, kind, priority) values
  ('pxs_store', 'prodx-digital', 'ProdXStore checkout (pay.prodxstore.com)', 'pxs', 10),
  ('creatorflow_payments', 'creatorflow', 'CreatorFlowAI plans and credit packs', 'creatorflow', 20)
on conflict (id) do nothing;

create table if not exists public.hq_product_business (
  product_id   uuid primary key references public.pxs_products(id) on delete cascade,
  business_id  text not null references public.hq_businesses(id),
  created_at   timestamptz not null default now()
);

create table if not exists public.hq_external_transactions (
  id             uuid primary key default gen_random_uuid(),
  source_id      text not null references public.hq_revenue_sources(id),
  business_id    text references public.hq_businesses(id),          -- null = the source's business
  external_ref   text not null check (length(external_ref) between 1 and 120),
  payment_ref    text,                                                -- e.g. Razorpay payment id, for de-duplication
  kind           text not null check (kind in ('sale', 'refund')),
  revenue_type   text not null default 'one_time' check (revenue_type in ('one_time', 'addon', 'subscription', 'credits')),
  occurred_at    timestamptz not null,
  product_ref    text,
  product_name   text,
  order_ref      text,
  amount_paise   bigint not null check (amount_paise >= 0),
  fee_paise      bigint check (fee_paise >= 0),
  discount_paise bigint check (discount_paise >= 0),
  currency       text not null default 'INR' check (currency = 'INR'),
  env            text not null default 'live' check (env in ('live', 'test')),
  created_at     timestamptz not null default now(),
  unique (source_id, external_ref, kind)
);

create table if not exists public.hq_costs (
  id            uuid primary key default gen_random_uuid(),
  business_id   text references public.hq_businesses(id),            -- null = shared across businesses
  cost_date     date not null,
  category      text not null check (category in ('advertising', 'software', 'payment_fees', 'ai_usage', 'other')),
  amount_paise  bigint not null check (amount_paise >= 0),          -- 0 = "confirmed: nothing spent"
  currency      text not null default 'INR' check (currency = 'INR'),
  vendor        text check (length(vendor) <= 80),
  note          text check (length(note) <= 300),
  source        text not null default 'manual',
  external_ref  text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create unique index if not exists hq_costs_external on public.hq_costs (source, external_ref) where external_ref is not null;
create index if not exists hq_costs_date on public.hq_costs (cost_date);

-- Indexes the aggregation reads by time.
create index if not exists pxs_transactions_paid_at on public.pxs_transactions (paid_at);
create index if not exists payments_created_at on public.payments (created_at);

-- RLS: HQ admins only. Writes from HQ for the registry and costs; ledger data is read through functions.
do $$
declare t text;
begin
  foreach t in array array['hq_businesses', 'hq_revenue_sources', 'hq_product_business', 'hq_external_transactions', 'hq_costs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists "hq admin all" on public.%I', t);
    execute format('create policy "hq admin all" on public.%I for all to authenticated using (public.has_role(auth.uid(), ''admin''::public.app_role)) with check (public.has_role(auth.uid(), ''admin''::public.app_role))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- unified ledger
-- One row per money event. amount_paise is always positive; kind says sale / refund / fee.
-- Store orders with add-ons are split into their items when the items add up to the payment, so add-on
-- revenue is visible; otherwise the payment is one row. CreatorFlowAI plans count as subscription
-- revenue, credit packs as credits. A payment seen in two sources (same Razorpay payment id) is kept
-- only from the source with the lowest priority number.
create or replace view public.hq_ledger as
with
fx as (
  select coalesce((select rate from public.fx_rates where base_currency = 'USD' and quote_currency = 'INR'
                    order by fetched_at desc limit 1), 85)::numeric as usd_inr
),
src as (select id, business_id, priority from public.hq_revenue_sources where active),
pxs_tx as (
  select t.*, coalesce(t.paid_at, t.created_at) as at,
         (select sum(i.price_paise) from public.pxs_order_items i where i.order_id = t.order_id) as items_sum
    from public.pxs_transactions t
   where t.status in ('success', 'refunded')
),
pxs_sales as (
  -- itemised: the payment equals the sum of its order items
  select 'pxs:' || t.id || ':' || i.id as row_key, 'pxs_store'::text as source_id,
         coalesce(pb.business_id, s.business_id) as business_id, t.payment_env as env, 'sale'::text as kind,
         case when i.kind = 'bump' then 'addon' else 'one_time' end as revenue_type,
         t.at as occurred_at, i.price_paise::bigint as amount_paise,
         i.product_id::text as product_ref, i.product_name, o.order_no as order_ref, t.razorpay_payment_id as payment_ref,
         s.priority, false as date_estimated, t.fee_paise is not null as fee_known
    from pxs_tx t
    join public.pxs_order_items i on i.order_id = t.order_id
    join public.pxs_orders o on o.id = t.order_id
    join src s on s.id = 'pxs_store'
    left join public.hq_product_business pb on pb.product_id = i.product_id
   where t.items_sum = t.amount_paise and t.kind = 'full'
  union all
  -- one row per payment (orders without items, deposits, balances, imported payments)
  select 'pxs:' || t.id, 'pxs_store', coalesce(pb.business_id, s.business_id), t.payment_env, 'sale',
         'one_time', t.at, t.amount_paise::bigint,
         t.product_id::text, t.product_name, o.order_no, t.razorpay_payment_id, s.priority, false, t.fee_paise is not null
    from pxs_tx t
    join src s on s.id = 'pxs_store'
    left join public.pxs_orders o on o.id = t.order_id
    left join public.hq_product_business pb on pb.product_id = t.product_id
   where t.items_sum is distinct from t.amount_paise or t.kind <> 'full'
),
pxs_fees as (
  select 'pxs-fee:' || t.id as row_key, 'pxs_store'::text as source_id, s.business_id, t.payment_env as env, 'fee'::text as kind,
         'fee'::text as revenue_type, t.at as occurred_at, t.fee_paise::bigint as amount_paise,
         t.product_id::text as product_ref, t.product_name, o.order_no as order_ref, t.razorpay_payment_id as payment_ref,
         s.priority, false as date_estimated, true as fee_known
    from pxs_tx t join src s on s.id = 'pxs_store' left join public.pxs_orders o on o.id = t.order_id
   where t.fee_paise is not null and t.fee_paise > 0
),
pxs_refunds_rows as (
  -- refunds recorded per Razorpay refund (orders with add-ons)
  select 'pxs-refund:' || r.id as row_key, 'pxs_store'::text as source_id,
         coalesce(pb.business_id, s.business_id) as business_id, r.payment_env as env, 'refund'::text as kind,
         case when i.kind = 'bump' then 'addon' else 'one_time' end as revenue_type,
         r.created_at as occurred_at, r.amount_paise::bigint as amount_paise,
         coalesce(i.product_id, t.product_id)::text as product_ref, coalesce(i.product_name, t.product_name) as product_name,
         o.order_no as order_ref, r.razorpay_payment_id as payment_ref, s.priority, false as date_estimated, true as fee_known
    from public.pxs_refunds r
    join src s on s.id = 'pxs_store'
    left join public.pxs_order_items i on i.id = r.item_id
    left join public.pxs_transactions t on t.razorpay_payment_id = r.razorpay_payment_id
    left join public.pxs_orders o on o.id = coalesce(r.order_id, t.order_id)
    left join public.hq_product_business pb on pb.product_id = coalesce(i.product_id, t.product_id)
  union all
  -- payments marked refunded with no refund record (orders without add-ons): full amount, dated at the update
  select 'pxs-refund-tx:' || t.id, 'pxs_store', coalesce(pb.business_id, s.business_id), t.payment_env, 'refund',
         'one_time', t.updated_at, t.amount_paise::bigint, t.product_id::text, t.product_name, o.order_no,
         t.razorpay_payment_id, s.priority, true, true
    from pxs_tx t
    join src s on s.id = 'pxs_store'
    left join public.pxs_orders o on o.id = t.order_id
    left join public.hq_product_business pb on pb.product_id = t.product_id
   where t.status = 'refunded'
     and not exists (select 1 from public.pxs_refunds r where r.razorpay_payment_id = t.razorpay_payment_id)
),
cf as (
  select p.*, s.business_id, s.priority,
         coalesce(p.amount_inr_paise::bigint,
                  case when p.currency = 'INR' then p.amount_cents::bigint end,
                  round(p.amount_cents * (select usd_inr from fx))::bigint) as inr_paise
    from public.payments p join src s on s.id = 'creatorflow_payments'
   where p.status in ('success', 'paid', 'captured', 'refunded')
),
cf_rows as (
  select 'cf:' || p.id as row_key, 'creatorflow_payments'::text as source_id, p.business_id,
         case when p.metadata ->> 'env' = 'test' then 'test' else 'live' end as env, 'sale'::text as kind,
         case when p.pack_id like 'plan\_%' then 'subscription' else 'credits' end as revenue_type,
         p.created_at as occurred_at, p.inr_paise as amount_paise, p.pack_id as product_ref, p.pack_id as product_name,
         coalesce(p.receipt_number, p.razorpay_order_id) as order_ref, p.razorpay_payment_id as payment_ref,
         p.priority, false as date_estimated, false as fee_known
    from cf p
  union all
  select 'cf-refund:' || p.id, 'creatorflow_payments', p.business_id,
         case when p.metadata ->> 'env' = 'test' then 'test' else 'live' end, 'refund',
         case when p.pack_id like 'plan\_%' then 'subscription' else 'credits' end,
         p.updated_at, p.inr_paise, p.pack_id, p.pack_id, coalesce(p.receipt_number, p.razorpay_order_id),
         p.razorpay_payment_id, p.priority, true, true
    from cf p where p.status = 'refunded'
),
ext as (
  select 'ext:' || e.id as row_key, e.source_id, coalesce(e.business_id, s.business_id) as business_id, e.env,
         e.kind, e.revenue_type, e.occurred_at, e.amount_paise, e.product_ref, e.product_name, e.order_ref,
         e.payment_ref, s.priority, false as date_estimated, (e.kind <> 'sale' or e.fee_paise is not null) as fee_known
    from public.hq_external_transactions e join src s on s.id = e.source_id
  union all
  select 'ext-fee:' || e.id, e.source_id, coalesce(e.business_id, s.business_id), e.env, 'fee', 'fee',
         e.occurred_at, e.fee_paise, e.product_ref, e.product_name, e.order_ref, e.payment_ref, s.priority, false, true
    from public.hq_external_transactions e join src s on s.id = e.source_id
   where e.kind = 'sale' and e.fee_paise > 0
),
all_rows as (
  select * from pxs_sales union all select * from pxs_fees union all select * from pxs_refunds_rows
  union all select * from cf_rows union all select * from ext
),
winner as (
  select payment_ref, min(priority) as priority from all_rows
   where payment_ref is not null and kind = 'sale' group by payment_ref
)
select r.row_key, r.source_id, r.business_id, r.env, r.kind, r.revenue_type, r.occurred_at,
       (r.occurred_at at time zone 'Asia/Kolkata')::date as ist_date,
       r.amount_paise, r.product_ref, r.product_name, r.order_ref, r.payment_ref, r.date_estimated, r.fee_known,
       (w.payment_ref is not null and r.priority <> w.priority) as duplicate
  from all_rows r left join winner w on w.payment_ref = r.payment_ref;

-- The view is read only through the functions below.
revoke all on public.hq_ledger from public, anon, authenticated;
grant select on public.hq_ledger to service_role;

-- ---------------------------------------------------------------- access check
create or replace function public.hq_assert_access()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return; end if;
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'forbidden: HQ admins only' using errcode = '42501';
  end if;
end $$;
revoke all on function public.hq_assert_access() from public, anon;
grant execute on function public.hq_assert_access() to authenticated, service_role;

-- ---------------------------------------------------------------- portfolio totals
create or replace function public.hq_portfolio(
  p_from date, p_to date, p_env text default 'live', p_business text default null, p_product text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  _fx numeric;
  _credit_usd constant numeric := 0.0054;   -- provider cost of one credit (same as hq_metrics)
  _out jsonb;
begin
  perform public.hq_assert_access();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalid period' using errcode = '22023'; end if;
  if p_to - p_from > 400 then raise exception 'period too long (max 400 days)' using errcode = '22023'; end if;
  if p_env not in ('live', 'test') then raise exception 'env must be live or test' using errcode = '22023'; end if;
  select coalesce((select rate from fx_rates where base_currency = 'USD' and quote_currency = 'INR' order by fetched_at desc limit 1), 85) into _fx;

  with
  l as (
    select * from hq_ledger
     where not duplicate and env = p_env and ist_date between p_from and p_to
       and (p_business is null or business_id = p_business)
       and (p_product is null or product_ref = p_product)
  ),
  biz as (
    select b.* from hq_businesses b
     where b.status <> 'archived' and (p_business is null or b.id = p_business)
  ),
  per as (
    select b.id, b.name, b.kind,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'sale'), 0) as gross,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'refund'), 0) as refunds,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'sale' and l.revenue_type = 'one_time'), 0) as one_time,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'sale' and l.revenue_type = 'addon'), 0) as addon,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'sale' and l.revenue_type = 'credits'), 0) as credits,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'sale' and l.revenue_type = 'subscription'), 0) as subscription,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'refund' and l.revenue_type = 'addon'), 0) as addon_refunds,
      count(distinct coalesce(l.order_ref, l.payment_ref, l.row_key)) filter (where l.kind = 'sale' and l.revenue_type in ('one_time', 'addon', 'credits')) as paid_orders,
      count(distinct coalesce(l.order_ref, l.payment_ref, l.row_key)) filter (where l.kind = 'sale' and l.revenue_type = 'addon') as addon_orders,
      count(distinct coalesce(l.order_ref, l.payment_ref, l.row_key)) filter (where l.kind = 'sale' and l.revenue_type = 'one_time') as main_orders,
      count(distinct coalesce(l.order_ref, l.payment_ref, l.row_key)) filter (where l.kind = 'sale' and l.revenue_type = 'subscription') as subscription_payments,
      count(*) filter (where l.kind = 'refund') as refund_count,
      bool_or(l.date_estimated) filter (where l.kind = 'refund') as refund_dates_estimated,
      coalesce(sum(l.amount_paise) filter (where l.kind = 'fee'), 0) as fees,
      -- payments whose Razorpay fee isn't recorded (CreatorFlowAI payments never record it)
      count(distinct coalesce(l.payment_ref, l.order_ref, l.row_key)) filter (where l.kind = 'sale' and not l.fee_known) as fee_unknown,
      count(*) filter (where l.kind = 'sale') as sale_rows
    from biz b left join l on l.business_id = b.id
    group by b.id, b.name, b.kind, b.sort_order
    order by b.sort_order
  ),
  costs as (
    select coalesce(c.business_id, '*') as business_id, c.category, sum(c.amount_paise) as amount, count(*) as n,
           count(distinct c.cost_date) as days
      from hq_costs c
     where c.cost_date between p_from and p_to and p_env = 'live'
       and (p_business is null or c.business_id = p_business or c.business_id is null)
     group by 1, 2
  ),
  ai as (  -- CreatorFlowAI generation cost, estimated from credits consumed
    select coalesce(sum(greatest(coalesce(credits_charged, 0) - coalesce(credits_refunded, 0), 0)), 0) as credits
      from credit_ledger
     where status = 'charged' and (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ),
  agents as (
    select coalesce(sum(cost_usd), 0) as usd from agent_runs
     where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ),
  brow as (
    select per.*,
      (select amount from costs c where c.business_id = per.id and c.category = 'advertising') as ads,
      (select days from costs c where c.business_id = per.id and c.category = 'advertising') as ad_days,
      (select coalesce(sum(amount), 0) from costs c where c.business_id = per.id and c.category in ('software', 'other', 'payment_fees', 'ai_usage')) as other_costs,
      case when per.id = 'creatorflow' and p_env = 'live' then
        round((select credits from ai) * _credit_usd * _fx * 100 + (select usd from agents) * _fx * 100)::bigint end as ai_cost
    from per
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to, 'timezone', 'Asia/Kolkata'),
    'env', p_env,
    'filters', jsonb_build_object('business', p_business, 'product', p_product),
    'generated_at', now(),
    'fx_usd_inr', _fx,
    'businesses', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'kind', r.kind,
        'revenue', jsonb_build_object(
          'gross_paise', r.gross, 'refunds_paise', r.refunds, 'net_paise', r.gross - r.refunds,
          'one_time_paise', r.one_time, 'addon_paise', r.addon, 'credits_paise', r.credits,
          'subscription_paise', r.subscription, 'addon_refunds_paise', r.addon_refunds,
          'refund_dates', case when coalesce(r.refund_dates_estimated, false) then 'estimated' else 'ok' end),
        'orders', jsonb_build_object('paid', r.paid_orders, 'with_addon', r.addon_orders, 'main', r.main_orders,
          'subscription_payments', r.subscription_payments, 'refunds', r.refund_count,
          'addon_attach_rate', case when r.main_orders > 0 then round(r.addon_orders::numeric / r.main_orders, 4) end),
        'payment_fees', jsonb_build_object('paise', r.fees,
          'status', case when r.sale_rows = 0 then 'ok' when r.fee_unknown = 0 then 'ok'
                         when r.fees > 0 then 'partial' else 'not_tracked' end,
          'sales_without_fee', r.fee_unknown),
        'discounts', jsonb_build_object('paise', null, 'status', 'not_tracked'),
        -- ad spend is entered per day (₹0 = confirmed no spend); fewer entered days than the period = partial
        'advertising', jsonb_build_object('paise', r.ads,
          'status', case when p_env = 'test' then 'not_applicable' when r.ads is null then 'not_entered'
                         when r.ad_days < (p_to - p_from + 1) then 'partial' else 'ok' end,
          'days_entered', coalesce(r.ad_days, 0), 'days_in_period', p_to - p_from + 1),
        'ai_usage', jsonb_build_object('paise', r.ai_cost,
          'status', case when p_env = 'test' then 'not_applicable' when r.ai_cost is not null then 'estimated' else 'not_tracked' end),
        'other_costs', jsonb_build_object('paise', case when p_env = 'test' then null else r.other_costs end,
          'status', case when p_env = 'test' then 'not_applicable' when r.other_costs > 0 then 'ok' else 'not_entered' end),
        'net_after_known_costs_paise', r.gross - r.refunds - r.fees - coalesce(r.ads, 0) - coalesce(r.ai_cost, 0) - r.other_costs,
        'cost_completeness', case
          when p_env = 'test' then 'not_applicable'
          when r.ads is null or r.ad_days < (p_to - p_from + 1) or (r.fee_unknown > 0) then 'partial' else 'complete' end
      ) order by r.sort_order) from (select brow.*, b.sort_order from brow join hq_businesses b on b.id = brow.id) r), '[]'::jsonb),
    'shared_costs', (select jsonb_build_object(
        'paise', case when p_env = 'test' then null else sum(amount) end,
        'status', case when p_env = 'test' then 'not_applicable' when count(*) = 0 then 'not_entered' else 'ok' end,
        'advertising_paise', sum(amount) filter (where category = 'advertising'),
        'other_paise', sum(amount) filter (where category <> 'advertising'))
      from costs where business_id = '*'),
    'totals', (select jsonb_build_object(
        'gross_paise', coalesce(sum(gross), 0), 'refunds_paise', coalesce(sum(refunds), 0),
        'net_paise', coalesce(sum(gross - refunds), 0), 'addon_paise', coalesce(sum(addon), 0),
        'subscription_paise', coalesce(sum(subscription), 0), 'credits_paise', coalesce(sum(credits), 0),
        'one_time_paise', coalesce(sum(one_time), 0), 'paid_orders', coalesce(sum(paid_orders), 0),
        'refund_count', coalesce(sum(refund_count), 0)) from brow),
    'subscriptions', case when p_business is null or p_business = 'creatorflow' then jsonb_build_object(
        'business', 'creatorflow',
        'active_by_plan', (select coalesce(jsonb_agg(jsonb_build_object('plan', plan_name, 'type', plan_type, 'count', n) order by n desc), '[]'::jsonb)
                             from (select plan_name, plan_type, count(*) n from subscriptions
                                    where status = 'active' and coalesce(plan_type, 'free') <> 'free' group by 1, 2) x),
        'new_in_period', (select count(*) from subscriptions where coalesce(plan_type, 'free') <> 'free'
                            and (started_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
        'payment_issues', (select count(*) from subscriptions where status = 'active' and payment_issue is not null),
        'revenue_in_period_paise', (select coalesce(sum(amount_paise), 0) from l where kind = 'sale' and revenue_type = 'subscription'),
        'mrr', jsonb_build_object('paise', null, 'status', 'not_tracked',
          'note', 'Plan prices are not stored with subscriptions; MRR needs the plan price list.'))
      else null end,
    'duplicates_suppressed', (select count(*) from hq_ledger where duplicate and env = p_env and ist_date between p_from and p_to),
    'notes', jsonb_build_array(
      'Days are calendar days in Asia/Kolkata.',
      'Discounts are not recorded by any checkout yet.',
      'CreatorFlowAI payments do not record Razorpay fees; store fees are recorded from the payment.',
      'AI usage is estimated from credits consumed (provider cost per credit) plus agent run costs.')
  ) into _out;
  return _out;
end $$;
revoke all on function public.hq_portfolio(date, date, text, text, text) from public, anon;
grant execute on function public.hq_portfolio(date, date, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------- ledger, keyset-paginated
create or replace function public.hq_ledger_page(
  p_from date, p_to date, p_env text default 'live', p_business text default null, p_product text default null,
  p_kind text default null, p_limit integer default 50, p_cursor_at timestamptz default null, p_cursor_key text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare _rows jsonb; _lim int := least(greatest(coalesce(p_limit, 50), 1), 500); _n int;
begin
  perform public.hq_assert_access();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'invalid period' using errcode = '22023'; end if;
  if p_env not in ('live', 'test') then raise exception 'env must be live or test' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.occurred_at desc, x.row_key desc), '[]'::jsonb), count(*) into _rows, _n from (
    select l.row_key, l.source_id, l.business_id, l.env, l.kind, l.revenue_type, l.occurred_at, l.ist_date,
           l.amount_paise, l.product_ref, l.product_name, l.order_ref, l.payment_ref, l.date_estimated, l.duplicate
      from hq_ledger l
     where l.env = p_env and l.ist_date between p_from and p_to
       and (p_business is null or l.business_id = p_business)
       and (p_product is null or l.product_ref = p_product)
       and (p_kind is null or l.kind = p_kind)
       and (p_cursor_at is null or (l.occurred_at, l.row_key) < (p_cursor_at, p_cursor_key))
     order by l.occurred_at desc, l.row_key desc
     limit _lim + 1) x;
  -- one extra row tells whether there is a next page
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(_rows) with ordinality a(e, i) where i <= _lim) z),
    'next_cursor', case when _n > _lim then jsonb_build_object('at', _rows -> (_lim - 1) -> 'occurred_at', 'key', _rows -> (_lim - 1) -> 'row_key') end);
end $$;
revoke all on function public.hq_ledger_page(date, date, text, text, text, text, integer, timestamptz, text) from public, anon;
grant execute on function public.hq_ledger_page(date, date, text, text, text, text, integer, timestamptz, text) to authenticated, service_role;

-- ---------------------------------------------------------------- daily series
create or replace function public.hq_daily(p_from date, p_to date, p_env text default 'live', p_business text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hq_assert_access();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'invalid period' using errcode = '22023'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('date', d.d::date, 'business_id', b.id,
            'gross_paise', coalesce(x.gross, 0), 'refunds_paise', coalesce(x.refunds, 0), 'net_paise', coalesce(x.gross, 0) - coalesce(x.refunds, 0))
            order by d.d, b.sort_order), '[]'::jsonb)
    from generate_series(p_from, p_to, interval '1 day') d(d)
    cross join hq_businesses b
    left join lateral (
      select sum(amount_paise) filter (where kind = 'sale') gross, sum(amount_paise) filter (where kind = 'refund') refunds
        from hq_ledger l where not l.duplicate and l.env = p_env and l.business_id = b.id and l.ist_date = d.d::date) x on true
   where b.status <> 'archived' and (p_business is null or b.id = p_business));
end $$;
revoke all on function public.hq_daily(date, date, text, text) from public, anon;
grant execute on function public.hq_daily(date, date, text, text) to authenticated, service_role;
