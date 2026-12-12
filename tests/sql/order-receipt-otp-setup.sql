CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA private;
CREATE SCHEMA extensions;
CREATE SCHEMA auth;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  email_confirmed_at timestamptz
);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('test.user_id', true),'')::uuid
$$;

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL,
  shop_id uuid NOT NULL,
  number text,
  status text NOT NULL,
  payment_method text NOT NULL,
  payment_status text NOT NULL,
  fulfillment_state text NOT NULL,
  seller_decision text,
  seller_decided_at timestamptz,
  paid_at timestamptz,
  accept_by timestamptz,
  due_by timestamptz,
  refund_due boolean NOT NULL DEFAULT false,
  cancel_reason text,
  delivery_mode text NOT NULL DEFAULT 'delivery',
  delivered_at timestamptz,
  delivered_by text,
  confirmed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_secrets (
  order_id uuid PRIMARY KEY,
  receipt_code_hash text NOT NULL
);
CREATE TABLE public.order_otp (
  order_id uuid PRIMARY KEY,
  code_hash text NOT NULL,
  salt text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  last_attempt_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL,
  status text NOT NULL,
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.wallet_holds(order_id uuid PRIMARY KEY,status text NOT NULL);
CREATE TABLE public.test_wallet_releases(order_id uuid PRIMARY KEY,reason text);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.notification_outbox (
  id bigserial PRIMARY KEY,
  notification_id uuid NOT NULL,
  channel text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(notification_id,channel)
);
CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active',
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL
);
CREATE TABLE public.notification_preferences (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  push_enabled boolean
);
CREATE TABLE public.notification_deliveries (
  id bigserial PRIMARY KEY,
  notification_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  UNIQUE(notification_id,subscription_id)
);

CREATE OR REPLACE FUNCTION private.take_limit(text, integer, interval)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
CREATE OR REPLACE FUNCTION private.valex_random_code6()
RETURNS text LANGUAGE sql AS $$ SELECT '123456'::text $$;
CREATE OR REPLACE FUNCTION private.valex_code_hash(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT md5(p_value) $$;

CREATE OR REPLACE FUNCTION public.notify_user(
  p_user uuid,p_kind text,p_title text,p_body text,p_key text,p_data jsonb
)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.notifications(user_id,kind,title,body,idempotency_key,data)
  VALUES(p_user,p_kind,p_title,p_body,p_key,p_data)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.log_security_event(
  p_kind text,p_severity text,p_target text,p_target_id text,p_data jsonb
)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;

CREATE OR REPLACE FUNCTION public.wallet_release_order(p_order uuid,p_reason text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.test_wallet_releases(order_id,reason) VALUES(p_order,p_reason)
  ON CONFLICT(order_id) DO UPDATE SET reason=excluded.reason;
END $$;

CREATE OR REPLACE FUNCTION public._restock(p_order uuid)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;

CREATE OR REPLACE FUNCTION private.queue_kobara_order_refund(p_order uuid,p_reason text)
RETURNS uuid LANGUAGE sql AS $$ SELECT p_order $$;

CREATE OR REPLACE FUNCTION public.owns_shop(p_shop uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
