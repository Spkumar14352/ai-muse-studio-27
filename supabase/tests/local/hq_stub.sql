-- Local stand-in for the CreatorFlowAI tables the HQ portfolio reads (columns as in the live project).
-- Used only to run supabase/tests/hq_portfolio.sql on a throw-away Postgres together with the
-- pxs_* baseline from the ProdxStore-Store repo. Never run against production.
create or replace function auth.role() returns text language sql stable as $$ select nullif(current_setting('test.role', true), '') $$;
do $$ begin create type public.app_role as enum ('admin', 'moderator', 'user'); exception when duplicate_object then null; end $$;
create table if not exists public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid not null, role public.app_role not null, created_at timestamptz default now(), unique (user_id, role));
create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
-- the pxs baseline's is_admin() says yes to anyone signed in; make it match the live one
create or replace function public.is_admin(_user_id uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select public.has_role(_user_id, 'admin') $$;
create table if not exists public.fx_rates (id uuid primary key default gen_random_uuid(), base_currency text, quote_currency text, rate numeric, provider text, status text, fetched_at timestamptz default now(), expires_at timestamptz, raw jsonb, created_at timestamptz default now());
create table if not exists public.payments (id uuid primary key default gen_random_uuid(), user_id uuid, razorpay_order_id text, razorpay_payment_id text, pack_id text, credits integer, amount_cents integer, currency text, status text, receipt_number text, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now(), price_usd_cents integer, conversion_rate numeric, amount_inr_paise integer, exchange_rate_source text, exchange_rate_fetched_at timestamptz);
create table if not exists public.subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid, plan_name text, status text, started_at timestamptz default now(), expires_at timestamptz, monthly_credit_limit integer, monthly_credits_used integer, unlimited_usage boolean, renews_at timestamptz, plan_type text, lifetime_access boolean, included_credits integer, last_credit_refill_at timestamptz, razorpay_subscription_id text, auto_renew boolean, payment_issue text);
create table if not exists public.credit_ledger (id uuid primary key default gen_random_uuid(), user_id uuid, action text, credits_charged integer, credits_refunded integer, status text, error text, source text, created_at timestamptz default now());
create table if not exists public.agent_runs (id uuid primary key default gen_random_uuid(), agent text, trigger text, summary text, output jsonb, ok boolean, error text, cost_usd numeric default 0, created_at timestamptz default now());
create table if not exists public.telegram_links (telegram_user_id bigint primary key, user_id uuid not null, telegram_username text, linked_at timestamptz default now());
create table if not exists public.agent_tasks (id uuid primary key default gen_random_uuid(), agent text, kind text, title text, body text, status text, priority int, source text, resolved_at timestamptz, created_at timestamptz default now());
create table if not exists public.razorpay_webhook_events (id uuid primary key default gen_random_uuid(), event_type text, razorpay_order_id text, razorpay_payment_id text, signature_verified boolean, http_status integer, error_message text, created_at timestamptz default now());
alter table public.payments enable row level security; alter table public.subscriptions enable row level security;
alter table public.telegram_links enable row level security;
grant select on all tables in schema public to anon, authenticated; grant all on all tables in schema public to service_role;
create table if not exists auth.users (id uuid primary key, email text);
grant usage on schema auth to anon, authenticated, service_role; grant execute on all functions in schema auth to anon, authenticated, service_role;
