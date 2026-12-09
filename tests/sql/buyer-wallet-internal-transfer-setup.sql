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
