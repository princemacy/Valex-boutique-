-- Minimal synthetic pre-feature VAlex schema for a disposable CI database.
-- This is not production data and is not a substitute for owner-run end-to-end checks.
create role anon nologin;
create role authenticated nologin;
DO $role_fixture$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END;
$role_fixture$;
create schema auth;
create schema private;
create schema extensions;
create extension pgcrypto with schema extensions;

create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz
);
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;

create table public.shops (
  id uuid primary key,
  owner_id uuid not null,
  name text
);
create table public.orders (
  id uuid primary key,
  shop_id uuid not null,
  created_at timestamptz not null default now(),
  status text not null default 'confirmed',
  payment_status text not null default 'received',
  subtotal_cents bigint not null default 0,
  discount_cents bigint not null default 0,
  total_cents bigint not null default 0,
  delivered_at timestamptz
);
create table public.influencer_shop_attributions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  influencer_id uuid not null,
  seller_id uuid not null,
  commission_rate_bps integer not null default 200,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now()+interval '365 days'
);
create table public.influencer_program_config (
  singleton boolean primary key default true,
  commission_hold_days integer
);
insert into public.influencer_program_config(singleton,commission_hold_days) values(true,7);

create table public.influencer_commission_debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  commission_id uuid,
  amount_cents bigint not null,
  outstanding_cents bigint not null,
  reason text not null,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create table public.influencer_commissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique,
  shop_id uuid not null,
  seller_id uuid not null,
  influencer_id uuid not null,
  attribution_id uuid not null,
  seller_partner_agreement_id uuid,
  base_cents bigint not null,
  rate_bps integer not null,
  amount_cents bigint not null,
  reversed_cents bigint not null default 0,
  offset_cents bigint not null default 0,
  status text not null default 'pending',
  available_at timestamptz,
  ledger_tx_id uuid,
  reversal_tx_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create function private.take_limit(text,integer,interval) returns void
language plpgsql as $$ begin return; end $$;

-- Additional columns/tables needed by the isolated seller-partner RLS smoke test.
alter table public.shops
  add column slug text,
  add column activity text,
  add column description text,
  add column department text,
  add column city text,
  add column phone text,
  add column logo_url text,
  add column banner_url text,
  add column is_active boolean not null default true,
  add column status text not null default 'pending',
  add column rejected_reason text,
  add column is_verified boolean not null default false,
  add column return_policy text not null default 'none';

alter table public.orders
  add column number text not null default 'VX-CI',
  add column buyer_id uuid;

create table public.profiles (
  id uuid primary key,
  first_name text,
  last_name text
);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  title text not null,
  qty integer not null default 1
);
create table public.influencer_applications (
  user_id uuid primary key,
  status text not null default 'pending'
);
create table public.influencer_shop_access (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  influencer_id uuid not null,
  status text not null default 'active',
  permissions text[] not null default '{}'
);
