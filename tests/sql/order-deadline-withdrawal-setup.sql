CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA private;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  is_blocked boolean NOT NULL DEFAULT false
);
CREATE TABLE public.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  status text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'pending',
  payment_method text NOT NULL,
  payment_status text NOT NULL,
  fulfillment_state text NOT NULL,
  delivery_mode text NOT NULL DEFAULT 'delivery',
  seller_decision text,
  seller_decided_at timestamptz,
  paid_at timestamptz,
  accept_by timestamptz,
  due_by timestamptz,
  refund_due boolean NOT NULL DEFAULT false,
  cancel_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.order_events (
  id bigserial PRIMARY KEY,
  order_id uuid NOT NULL,
  status text NOT NULL,
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_cents bigint NOT NULL,
  fee_cents bigint NOT NULL DEFAULT 0,
  net_cents bigint NOT NULL DEFAULT 0,
  provider text NOT NULL DEFAULT 'moncash',
  destination_masked text,
  status text NOT NULL DEFAULT 'requested',
  idempotency_key text NOT NULL UNIQUE,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  paid_ref text,
  note text
);
CREATE TABLE public.test_restocked_orders(order_id uuid PRIMARY KEY);
CREATE TABLE public.test_refund_queue(order_id uuid PRIMARY KEY, reason text);
CREATE TABLE public.test_notifications(
  user_id uuid, kind text, title text, body text, idempotency_key text, payload jsonb
);
CREATE TABLE public.influencer_commission_payout_allocations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'reserved'
);

CREATE OR REPLACE FUNCTION public._restock(p_order uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.test_restocked_orders(order_id) VALUES(p_order)
  ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION private.queue_kobara_order_refund(p_order uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.test_refund_queue(order_id,reason) VALUES(p_order,p_reason)
  ON CONFLICT(order_id) DO UPDATE SET reason=excluded.reason;
  RETURN p_order;
END $$;

CREATE OR REPLACE FUNCTION public.notify_user(
  p_user uuid,p_kind text,p_title text,p_body text,p_key text,p_payload jsonb
)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.test_notifications(user_id,kind,title,body,idempotency_key,payload)
  VALUES(p_user,p_kind,p_title,p_body,p_key,p_payload);
END $$;

CREATE OR REPLACE FUNCTION public.notify_withdrawal_event()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.notify_user(
      NEW.user_id,
      'withdrawal_' || NEW.status,
      'Retrait ' || NEW.status,
      'Votre retrait est ' || NEW.status || '.',
      'withdrawal:' || NEW.id::text || ':status:' || NEW.status,
      jsonb_build_object('withdrawal_id',NEW.id,'status',NEW.status)
    );
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER withdrawal_requests_notify
AFTER UPDATE OF status ON public.withdrawal_requests
FOR EACH ROW EXECUTE FUNCTION public.notify_withdrawal_event();
