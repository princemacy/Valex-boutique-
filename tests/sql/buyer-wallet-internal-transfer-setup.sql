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
  memo text NOT NULL,
  provider text
);

CREATE TABLE public.buyer_wallet_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  amount_cents bigint NOT NULL,
  fee_cents bigint NOT NULL DEFAULT 0,
  method text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.fee_config (
  code text NOT NULL,
  label text NOT NULL DEFAULT '',
  rate_bps integer NOT NULL,
  payer text NOT NULL DEFAULT 'seller',
  base text NOT NULL DEFAULT 'payment_amount',
  applies_to text[] NOT NULL,
  provider text,
  active boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 10,
  notes text NOT NULL DEFAULT ''
);
INSERT INTO public.fee_config(code, label, rate_bps, applies_to, active)
VALUES ('valex_commission','Commission VAlex',50,ARRAY['sale','withdrawal'],true);
