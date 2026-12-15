DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

CREATE SCHEMA auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  username text NOT NULL,
  is_blocked boolean DEFAULT false
);
CREATE TABLE public.buyer_wallets (
  user_id uuid PRIMARY KEY,
  balance_cents bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.buyer_wallet_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  sender_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  gross_cents bigint NOT NULL,
  fee_cents bigint NOT NULL,
  net_cents bigint NOT NULL
);
CREATE TABLE public.valex_internal_transfer_fees (
  transfer_id uuid PRIMARY KEY,
  fee_cents bigint NOT NULL
);
CREATE TABLE public.buyer_wallet_transactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  transaction_type text NOT NULL,
  amount_cents bigint NOT NULL,
  balance_after_cents bigint NOT NULL,
  purpose text NOT NULL,
  reference_id text NOT NULL,
  memo text NOT NULL
);


-- Minimal fee configuration and order types needed to compile the transaction-fee migration.
CREATE TABLE public.fee_config (
  code text PRIMARY KEY,
  label text NOT NULL,
  rate_bps integer NOT NULL,
  payer text NOT NULL,
  base text NOT NULL,
  applies_to text[] NOT NULL,
  provider text,
  active boolean NOT NULL,
  priority integer NOT NULL,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.fee_config(code,label,rate_bps,payer,base,applies_to,provider,active,priority,notes)
VALUES
  ('valex_wallet_fee','Frais VAlex portefeuille',500,'requester','withdrawal_amount',ARRAY['deposit','withdrawal']::text[],NULL,true,11,'Keep existing wallet fee at 5%.'),
  ('kobara','Frais Kobara',390,'seller','payment_amount',ARRAY['sale']::text[],'kobara',true,20,'Existing provider fee at 3.9%.');

DO $$ BEGIN
  CREATE TYPE public.order_status AS ENUM ('pending','confirmed','shipped','delivered','cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE public.checkout_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid,
  provider text,
  method text,
  currency text,
  amount_cents bigint,
  status text,
  environment text,
  expires_at timestamptz,
  provider_payment_id text,
  provider_reference text,
  provider_fee_cents bigint,
  provider_net_cents bigint,
  paid_at timestamptz,
  updated_at timestamptz DEFAULT now()
);
