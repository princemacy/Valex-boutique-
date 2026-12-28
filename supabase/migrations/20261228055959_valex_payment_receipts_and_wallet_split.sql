-- Reçus détaillés, partage comptable du checkout wallet et remboursements intégraux.
-- Une fiche représente un débit de panier (y compris un panier multi-boutiques).
-- Les snapshots sont persistés au moment du paiement ; les fonds vendeur ET la
-- part VAlex restent bloqués jusqu'à la confirmation de réception.

BEGIN;

CREATE SEQUENCE IF NOT EXISTS private.valex_wallet_payment_receipt_seq;
REVOKE ALL ON SEQUENCE private.valex_wallet_payment_receipt_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS private.wallet_payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE DEFAULT (
    'VX-REC-' ||
    to_char(clock_timestamp() AT TIME ZONE 'America/Port-au-Prince', 'YYYYMMDD') ||
    '-' || lpad(nextval('private.valex_wallet_payment_receipt_seq'::regclass)::text, 8, '0')
  ),
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  cart_hash text NOT NULL,
  currency text NOT NULL DEFAULT 'HTG' CHECK (currency = 'HTG'),
  payment_method text NOT NULL DEFAULT 'valex_wallet' CHECK (payment_method = 'valex_wallet'),
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'partially_refunded', 'refunded')),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  balance_before_cents bigint CHECK (balance_before_cents IS NULL OR balance_before_cents >= 0),
  balance_after_cents bigint CHECK (balance_after_cents IS NULL OR balance_after_cents >= 0),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  ledger_transaction_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (buyer_id, idempotency_key)
);

ALTER TABLE private.wallet_payment_receipts
  DROP CONSTRAINT IF EXISTS wallet_payment_receipts_payment_method_check,
  ADD CONSTRAINT wallet_payment_receipts_payment_method_check
    CHECK (payment_method IN ('valex_wallet','natcash','moncash','card')),
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS provider_payment_id text,
  ADD COLUMN IF NOT EXISTS provider_reference text,
  ADD COLUMN IF NOT EXISTS provider_currency text,
  ADD COLUMN IF NOT EXISTS provider_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS provider_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS provider_net_minor bigint,
  ADD COLUMN IF NOT EXISTS exchange_rate_htg_per_usd numeric(18,8);

ALTER TABLE private.wallet_payment_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.wallet_payment_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.wallet_payment_receipts FROM service_role;

ALTER TABLE public.wallet_holds
  ADD COLUMN IF NOT EXISTS buyer_paid_cents bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_cents bigint,
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES private.wallet_payment_receipts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS ledger_transaction_id uuid REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT;

ALTER TABLE public.wallet_holds
  ADD CONSTRAINT wallet_holds_buyer_paid_cents_check
    CHECK (buyer_paid_cents IS NULL OR buyer_paid_cents > 0),
  ADD CONSTRAINT wallet_holds_platform_fee_cents_check
    CHECK (platform_fee_cents IS NULL OR platform_fee_cents >= 0);

ALTER TABLE public.wallet_checkouts
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES private.wallet_payment_receipts(id) ON DELETE RESTRICT;

ALTER TABLE public.checkout_groups
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES private.wallet_payment_receipts(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS checkout_groups_receipt_id_unique
  ON public.checkout_groups(receipt_id)
  WHERE receipt_id IS NOT NULL;

ALTER TABLE public.buyer_wallet_topups
  DROP CONSTRAINT IF EXISTS buyer_wallet_topups_method_check,
  ADD CONSTRAINT buyer_wallet_topups_method_check
    CHECK (method IN ('moncash','natcash','card')),
  ADD COLUMN IF NOT EXISTS receipt_id uuid REFERENCES private.wallet_payment_receipts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS provider_currency text,
  ADD COLUMN IF NOT EXISTS provider_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS provider_net_minor bigint,
  ADD COLUMN IF NOT EXISTS provider_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS exchange_rate_htg_per_usd numeric(18,8);

INSERT INTO public.app_settings(key,value)
VALUES ('kobara_card_enabled','off')
ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS buyer_wallet_topups_receipt_id_idx
  ON public.buyer_wallet_topups(receipt_id)
  WHERE receipt_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS wallet_checkouts_receipt_id_unique
  ON public.wallet_checkouts(receipt_id)
  WHERE receipt_id IS NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS wallet_receipt_id uuid
    REFERENCES private.wallet_payment_receipts(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS wallet_payment_receipts_buyer_created_idx
  ON private.wallet_payment_receipts(buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS wallet_holds_receipt_id_idx
  ON public.wallet_holds(receipt_id)
  WHERE receipt_id IS NOT NULL;

-- Snapshot déterministe des commandes, lignes et règles de répartition.
-- p_legacy=true conserve la répartition réellement passée dans l'ancien grand livre :
-- l'ancien checkout avait crédité le vendeur du montant brut, sans commission VAlex.
CREATE OR REPLACE FUNCTION private.wallet_receipt_orders(
  p_order_ids uuid[],
  p_legacy boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'order_id', o.id,
        'order_number', o.number,
        'shop_id', o.shop_id,
        'shop_name', sh.name,
        'created_at', o.created_at,
        'fulfillment_state', CASE WHEN p_legacy THEN o.fulfillment_state ELSE 'paid' END,
        'payment_status', CASE WHEN p_legacy THEN o.payment_status ELSE 'received' END,
        'seller_decision', CASE WHEN p_legacy THEN o.seller_decision ELSE 'pending' END,
        'paid_at', CASE
          WHEN p_legacy THEN o.paid_at
          ELSE COALESCE(o.paid_at, now())
        END,
        'accept_by', CASE
          WHEN p_legacy THEN o.accept_by
          ELSE COALESCE(o.accept_by, COALESCE(o.paid_at, now()) + interval '24 hours')
        END,
        'subtotal_cents', o.subtotal_cents,
        'discount_cents', COALESCE(o.discount_cents, 0),
        'shipping_cents', COALESCE(o.shipping_cents, 0),
        'delivery_fee_cents', COALESCE(o.delivery_fee_cents, 0),
        'total_cents', o.total_cents,
        'delivery_mode', o.delivery_mode,
        'delivered_by', o.delivered_by,
        'platform_fee_cents',
          CASE
            WHEN p_legacy THEN COALESCE(h.platform_fee_cents, 0)
            WHEN o.delivered_by = 'valex'
              THEN LEAST(GREATEST(COALESCE(o.commission_cents, 0), 0), o.total_cents)
            ELSE 0
          END,
        'seller_blocked_cents',
          CASE
            WHEN p_legacy THEN COALESCE(h.amount_cents, o.total_cents)
            ELSE GREATEST(
              o.total_cents -
              CASE
                WHEN o.delivered_by = 'valex'
                  THEN LEAST(GREATEST(COALESCE(o.commission_cents, 0), 0), o.total_cents)
                ELSE 0
              END,
              0
            )
          END,
        'items_count', COALESCE((
          SELECT SUM(oi.qty)::bigint
          FROM public.order_items oi
          WHERE oi.order_id = o.id
        ), 0),
        'items', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'title', oi.title,
              'variant_label', oi.variant_label,
              'quantity', oi.qty,
              'unit_price_cents', oi.unit_price_cents,
              'line_total_cents', COALESCE(oi.line_total_cents, oi.unit_price_cents * oi.qty),
              'image_path', oi.image_path
            )
            ORDER BY oi.title, oi.variant_label
          )
          FROM public.order_items oi
          WHERE oi.order_id = o.id
        ), '[]'::jsonb),
        'delivery', jsonb_build_object(
          'mode', o.delivery_mode,
          'recipient', o.ship_name,
          'phone', o.ship_phone,
          'department', o.ship_department,
          'city', o.ship_city,
          'landmark', o.ship_landmark
        )
      )
      ORDER BY o.created_at, o.id
    ),
    '[]'::jsonb
  )
  FROM public.orders o
  JOIN public.shops sh ON sh.id = o.shop_id
  LEFT JOIN public.wallet_holds h ON h.order_id = o.id
  WHERE o.id = ANY(p_order_ids);
$function$;

REVOKE ALL ON FUNCTION private.wallet_receipt_orders(uuid[], boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.wallet_receipt_orders(uuid[], boolean) FROM service_role;

-- Conversion des anciens checkout déjà réussis en reçus historiques.
-- Aucun solde ni mouvement du grand livre n'est modifié par ce backfill.
DO $backfill$
DECLARE
  c record;
  v_order_ids uuid[];
  v_order_count integer;
  v_total bigint;
  v_balance_after bigint;
  v_balance_before bigint;
  v_snapshot jsonb;
  v_details jsonb;
  v_receipt_id uuid;
  v_receipt_number text;
  v_ledger_ids uuid[];
  v_buyer_name text;
  v_buyer_phone text;
  v_subtotal bigint;
  v_discount bigint;
  v_shipping bigint;
  v_platform_fee bigint;
  v_seller_blocked bigint;
BEGIN
  FOR c IN
    SELECT *
    FROM public.wallet_checkouts
    WHERE receipt_id IS NULL
      AND result->>'ok' = 'true'
      AND jsonb_typeof(result->'orders') = 'array'
    ORDER BY created_at, id
  LOOP
    SELECT array_agg((e.value->>'order_id')::uuid)
      INTO v_order_ids
    FROM jsonb_array_elements(c.result->'orders') AS e(value)
    WHERE NULLIF(e.value->>'order_id', '') IS NOT NULL;

    IF COALESCE(array_length(v_order_ids, 1), 0) = 0 THEN
      CONTINUE;
    END IF;

    SELECT COUNT(*), COALESCE(SUM(o.total_cents), 0)
      INTO v_order_count, v_total
    FROM public.orders o
    WHERE o.id = ANY(v_order_ids)
      AND o.buyer_id = c.buyer_id
      AND o.paid_from_wallet = true;

    IF v_order_count <> array_length(v_order_ids, 1)
       OR v_total <= 0
       OR v_total <> NULLIF(c.result->>'total_cents', '')::bigint THEN
      CONTINUE;
    END IF;

    v_snapshot := private.wallet_receipt_orders(v_order_ids, true);

    SELECT
      COALESCE(SUM((e.value->>'subtotal_cents')::bigint), 0),
      COALESCE(SUM((e.value->>'discount_cents')::bigint), 0),
      COALESCE(SUM((e.value->>'shipping_cents')::bigint), 0),
      COALESCE(SUM((e.value->>'platform_fee_cents')::bigint), 0),
      COALESCE(SUM((e.value->>'seller_blocked_cents')::bigint), 0)
    INTO v_subtotal, v_discount, v_shipping, v_platform_fee, v_seller_blocked
    FROM jsonb_array_elements(v_snapshot) AS e(value);

    SELECT
      NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
      p.phone
    INTO v_buyer_name, v_buyer_phone
    FROM public.profiles p
    WHERE p.id = c.buyer_id;

    v_balance_after := NULLIF(c.result->>'balance_cents', '')::bigint;
    v_balance_before := CASE
      WHEN v_balance_after IS NULL THEN NULL
      ELSE v_balance_after + v_total
    END;

    SELECT COALESCE(array_agg(lt.id), '{}'::uuid[])
      INTO v_ledger_ids
    FROM public.ledger_transactions lt
    WHERE lt.idempotency_key = ANY(
      ARRAY(SELECT 'order-pay:' || x::text FROM unnest(v_order_ids) AS u(x))
    );

    v_receipt_id := gen_random_uuid();
    v_details := jsonb_build_object(
      'buyer', jsonb_build_object('name', v_buyer_name, 'phone', v_buyer_phone),
      'payment_channel', 'Carte VAlex',
      'historical_snapshot', true,
      'summary', jsonb_build_object(
        'orders_count', jsonb_array_length(v_snapshot),
        'subtotal_cents', v_subtotal,
        'discount_cents', v_discount,
        'shipping_cents', v_shipping,
        'total_cents', v_total,
        'platform_fee_cents', v_platform_fee,
        'seller_blocked_cents', v_seller_blocked
      ),
      'orders', v_snapshot
    );

    INSERT INTO private.wallet_payment_receipts(
      id, buyer_id, idempotency_key, cart_hash, total_cents,
      balance_before_cents, balance_after_cents, details,
      ledger_transaction_ids, created_at
    )
    VALUES (
      v_receipt_id, c.buyer_id, c.idempotency_key, c.cart_hash, v_total,
      v_balance_before, v_balance_after, v_details,
      v_ledger_ids, c.created_at
    )
    RETURNING receipt_number INTO v_receipt_number;

    UPDATE public.wallet_checkouts
    SET receipt_id = v_receipt_id,
        result = result || jsonb_build_object(
          'receipt_id', v_receipt_id,
          'receipt_number', v_receipt_number
        )
    WHERE id = c.id;

    UPDATE public.orders
    SET wallet_receipt_id = v_receipt_id,
        payment_ref = COALESCE(payment_ref, 'VAlex ' || v_receipt_number)
    WHERE id = ANY(v_order_ids)
      AND buyer_id = c.buyer_id
      AND paid_from_wallet = true;

    UPDATE public.wallet_holds h
    SET receipt_id = v_receipt_id,
        buyer_paid_cents = COALESCE(h.buyer_paid_cents, h.amount_cents),
        platform_fee_cents = COALESCE(h.platform_fee_cents, 0),
        ledger_transaction_id = COALESCE(
          h.ledger_transaction_id,
          (
            SELECT lt.id
            FROM public.ledger_transactions lt
            WHERE lt.idempotency_key = 'order-pay:' || h.order_id::text
          )
        )
    WHERE h.order_id = ANY(v_order_ids);
  END LOOP;
END
$backfill$;

-- Une commande payée depuis le portefeuille crée trois écritures possibles :
-- débit acheteur (total), crédit vendeur bloqué (net), crédit VAlex bloqué (commission).
CREATE OR REPLACE FUNCTION private.wallet_order_pay_receipt(
  p_buyer uuid,
  p_seller uuid,
  p_order uuid,
  p_amount bigint,
  p_seller_net bigint,
  p_platform_fee bigint,
  p_number text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_buyer_account uuid;
  v_seller_account uuid;
  v_platform_account uuid;
  v_available bigint;
  v_lines jsonb;
  v_transaction_id uuid;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0
     OR p_seller_net IS NULL OR p_seller_net < 0
     OR p_platform_fee IS NULL OR p_platform_fee < 0
     OR p_seller_net + p_platform_fee <> p_amount THEN
    RAISE EXCEPTION 'Répartition du paiement invalide.';
  END IF;

  v_buyer_account := public.wallet_account_for(p_buyer);
  v_seller_account := public.wallet_account_for(p_seller);

  IF p_platform_fee > 0 THEN
    v_platform_account := public.platform_account('valex_revenue');
    IF v_platform_account IS NULL THEN
      RAISE EXCEPTION 'Le compte comptable VAlex est indisponible.';
    END IF;
  END IF;

  SELECT available_cents
    INTO v_available
  FROM public.wallet_accounts
  WHERE id = v_buyer_account
  FOR UPDATE;

  IF COALESCE(v_available, 0) < p_amount THEN
    RAISE EXCEPTION 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
      ceil((p_amount - COALESCE(v_available, 0)) / 100.0);
  END IF;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_buyer_account, 'bucket', 'available', 'amount_cents', -p_amount),
    jsonb_build_object('account_id', v_seller_account, 'bucket', 'blocked', 'amount_cents', p_seller_net),
    jsonb_build_object('account_id', v_platform_account, 'bucket', 'blocked', 'amount_cents', p_platform_fee)
  );

  SELECT COALESCE(jsonb_agg(e.value), '[]'::jsonb)
    INTO v_lines
  FROM jsonb_array_elements(v_lines) AS e(value)
  WHERE (e.value->>'amount_cents')::bigint <> 0;

  v_transaction_id := public.ledger_post(
    'order-pay:' || p_order::text,
    'sale',
    p_amount,
    v_lines,
    p_order,
    NULL,
    'Commande ' || COALESCE(p_number, '') || ' payée avec la Carte VAlex',
    p_buyer
  );

  SELECT available_cents
    INTO v_available
  FROM public.wallet_accounts
  WHERE id = v_buyer_account;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents, balance_after_cents,
    status, purpose, reference_id, memo
  )
  VALUES (
    p_buyer, 'order-pay:' || p_order::text, 'purchase', p_amount, v_available,
    'posted', 'order', p_order::text, 'Commande ' || COALESCE(p_number, '')
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN v_transaction_id;
END
$function$;

REVOKE ALL ON FUNCTION private.wallet_order_pay_receipt(uuid, uuid, uuid, bigint, bigint, bigint, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.wallet_order_pay_receipt(uuid, uuid, uuid, bigint, bigint, bigint, text)
  FROM service_role;

-- À la réception, les fonds bloqués du vendeur ET la commission VAlex deviennent disponibles.
CREATE OR REPLACE FUNCTION private.wallet_release_hold(
  p_order uuid,
  p_memo text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  h public.wallet_holds%rowtype;
  v_seller_account uuid;
  v_platform_account uuid;
  v_platform_fee bigint;
  v_total bigint;
  v_lines jsonb;
  o_number text;
BEGIN
  SELECT *
    INTO h
  FROM public.wallet_holds
  WHERE order_id = p_order
  FOR UPDATE;

  IF NOT FOUND OR h.status <> 'held' THEN
    RETURN false;
  END IF;

  v_platform_fee := COALESCE(h.platform_fee_cents, 0);
  v_total := h.amount_cents + v_platform_fee;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Montant bloqué invalide.';
  END IF;

  v_seller_account := public.wallet_account_for(h.user_id);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_seller_account, 'bucket', 'blocked', 'amount_cents', -h.amount_cents),
    jsonb_build_object('account_id', v_seller_account, 'bucket', 'available', 'amount_cents', h.amount_cents)
  );

  IF v_platform_fee > 0 THEN
    v_platform_account := public.platform_account('valex_revenue');
    IF v_platform_account IS NULL THEN
      RAISE EXCEPTION 'Le compte comptable VAlex est indisponible.';
    END IF;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_platform_account, 'bucket', 'blocked', 'amount_cents', -v_platform_fee),
      jsonb_build_object('account_id', v_platform_account, 'bucket', 'available', 'amount_cents', v_platform_fee)
    );
  END IF;

  PERFORM public.ledger_post(
    'sale-release:' || p_order::text,
    'settlement',
    v_total,
    v_lines,
    p_order,
    NULL,
    COALESCE(NULLIF(trim(p_memo), ''), 'Vente libérée après confirmation de réception'),
    NULL
  );

  UPDATE public.wallet_holds
  SET status = 'released', released_at = now()
  WHERE id = h.id;

  SELECT number INTO o_number FROM public.orders WHERE id = p_order;

  PERFORM public.notify_user(
    h.user_id,
    'wallet_release',
    'Paiement disponible',
    'Le paiement net de la commande ' || COALESCE(o_number, '') ||
      ' est maintenant disponible dans votre portefeuille.',
    'wallet-release:' || p_order::text,
    jsonb_build_object(
      'order_id', p_order,
      'amount_cents', h.amount_cents,
      'platform_fee_cents', v_platform_fee
    )
  );

  RETURN true;
END
$function$;

-- Un remboursement avant libération restitue exactement le débit acheteur,
-- en reprenant la part bloquée du vendeur ET la commission VAlex bloquée.
CREATE OR REPLACE FUNCTION private.wallet_refund_order(
  p_order uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.orders%rowtype;
  h public.wallet_holds%rowtype;
  v_buyer_account uuid;
  v_seller_account uuid;
  v_platform_account uuid;
  v_buyer_paid bigint;
  v_platform_fee bigint;
  v_available bigint;
  v_lines jsonb;
BEGIN
  SELECT * INTO o
  FROM public.orders
  WHERE id = p_order
  FOR UPDATE;

  IF o.id IS NULL THEN
    RAISE EXCEPTION 'Commande introuvable.';
  END IF;
  IF NOT o.paid_from_wallet THEN
    RETURN false;
  END IF;

  SELECT * INTO h
  FROM public.wallet_holds
  WHERE order_id = p_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun montant bloqué pour cette commande.';
  END IF;
  IF h.status = 'refunded' THEN
    RETURN true;
  END IF;
  IF h.status = 'released' THEN
    RAISE EXCEPTION 'Les fonds ont déjà été versés au vendeur : remboursement manuel requis.';
  END IF;

  v_platform_fee := COALESCE(h.platform_fee_cents, 0);
  v_buyer_paid := COALESCE(h.buyer_paid_cents, h.amount_cents);

  IF v_buyer_paid <= 0 OR v_buyer_paid <> h.amount_cents + v_platform_fee THEN
    RAISE EXCEPTION 'Le montant de remboursement ne correspond pas au paiement initial.';
  END IF;

  v_buyer_account := public.wallet_account_for(o.buyer_id);
  v_seller_account := public.wallet_account_for(h.user_id);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_seller_account, 'bucket', 'blocked', 'amount_cents', -h.amount_cents),
    jsonb_build_object('account_id', v_buyer_account, 'bucket', 'available', 'amount_cents', v_buyer_paid)
  );

  IF v_platform_fee > 0 THEN
    v_platform_account := public.platform_account('valex_revenue');
    IF v_platform_account IS NULL THEN
      RAISE EXCEPTION 'Le compte comptable VAlex est indisponible.';
    END IF;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_platform_account, 'bucket', 'blocked', 'amount_cents', -v_platform_fee)
    );
  END IF;

  PERFORM public.ledger_post(
    'order-refund:' || p_order::text,
    'refund',
    v_buyer_paid,
    v_lines,
    p_order,
    NULL,
    'Remboursement commande ' || o.number,
    o.buyer_id
  );

  SELECT available_cents INTO v_available
  FROM public.wallet_accounts
  WHERE id = v_buyer_account;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents, balance_after_cents,
    status, purpose, reference_id, memo
  )
  VALUES (
    o.buyer_id,
    'order-refund:' || p_order::text,
    'refund',
    v_buyer_paid,
    v_available,
    'posted',
    'order_refund',
    p_order::text,
    'Remboursement commande ' || o.number
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  UPDATE public.wallet_holds
  SET status = 'refunded', released_at = now()
  WHERE id = h.id;

  IF h.receipt_id IS NOT NULL THEN
    UPDATE private.wallet_payment_receipts r
    SET status = CASE
      WHEN NOT EXISTS (
        SELECT 1 FROM public.wallet_holds remaining
        WHERE remaining.receipt_id = h.receipt_id
          AND remaining.status <> 'refunded'
      ) THEN 'refunded'
      ELSE 'partially_refunded'
    END
    WHERE r.id = h.receipt_id;
  END IF;

  UPDATE public.orders
  SET payment_status = 'refunded',
      fulfillment_state = 'refunded',
      status = 'cancelled',
      refund_due = false,
      updated_at = now()
  WHERE id = p_order;

  INSERT INTO public.order_events(order_id, status, actor_id, note)
  VALUES (
    p_order,
    'refunded',
    NULL,
    'Remboursement intégral crédité sur le portefeuille VAlex.'
  );

  RETURN true;
END
$function$;

-- Checkout multi-boutiques atomique et idempotent avec reçu financier unique.
CREATE OR REPLACE FUNCTION public.wallet_checkout(
  p_orders jsonb,
  p_address uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  v_key text := trim(COALESCE(p_idempotency_key, ''));
  v_hash text;
  v_prev public.wallet_checkouts%rowtype;
  v_entry jsonb;
  v_shop uuid;
  v_items jsonb;
  v_pickup boolean;
  v_note text;
  v_order record;
  v_ids uuid[] := '{}'::uuid[];
  v_id uuid;
  v_total bigint;
  v_balance_before bigint;
  v_balance_after bigint;
  v_account uuid;
  v_seller uuid;
  v_shop_name text;
  v_seller_net bigint;
  v_platform_fee bigint;
  v_ledger_id uuid;
  v_ledger_ids uuid[] := '{}'::uuid[];
  v_orders_snapshot jsonb;
  v_receipt_details jsonb;
  v_receipt_id uuid := gen_random_uuid();
  v_receipt_number text;
  v_buyer_name text;
  v_buyer_phone text;
  v_subtotal bigint;
  v_discount bigint;
  v_shipping bigint;
  v_platform_fee_total bigint;
  v_seller_blocked_total bigint;
  o public.orders%rowtype;
  v_out jsonb := '[]'::jsonb;
  v_result jsonb;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour commander.';
  END IF;
  PERFORM private.take_limit('wallet_checkout', 10, interval '10 minutes');

  IF length(v_key) < 16 OR length(v_key) > 120 THEN
    RAISE EXCEPTION 'Clé de commande invalide.';
  END IF;
  IF p_orders IS NULL OR jsonb_typeof(p_orders) <> 'array'
     OR jsonb_array_length(p_orders) < 1 OR jsonb_array_length(p_orders) > 10 THEN
    RAISE EXCEPTION 'Le panier doit contenir entre 1 et 10 boutiques.';
  END IF;
  IF COALESCE((SELECT value FROM public.app_settings WHERE key = 'online_pay'), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Les commandes sont temporairement indisponibles.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND is_blocked) THEN
    RAISE EXCEPTION 'Ce compte ne peut pas passer de commande.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('wallet-checkout:' || me::text || ':' || v_key, 0));
  v_hash := md5(p_orders::text || COALESCE(p_address::text, ''));

  SELECT * INTO v_prev
  FROM public.wallet_checkouts
  WHERE buyer_id = me AND idempotency_key = v_key;

  IF FOUND THEN
    IF v_prev.cart_hash <> v_hash THEN
      RAISE EXCEPTION 'Cette clé a déjà été utilisée pour un autre panier.';
    END IF;
    RETURN v_prev.result || jsonb_build_object('reused', true);
  END IF;

  IF (
    SELECT COUNT(DISTINCT value->>'shop_id')
    FROM jsonb_array_elements(p_orders)
  ) <> jsonb_array_length(p_orders) THEN
    RAISE EXCEPTION 'Une boutique apparaît plusieurs fois dans le panier.';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_orders) LOOP
    IF jsonb_typeof(v_entry) <> 'object' THEN
      RAISE EXCEPTION 'Une ligne de commande est invalide.';
    END IF;

    v_shop := NULLIF(trim(v_entry->>'shop_id'), '')::uuid;
    v_items := v_entry->'items';
    v_pickup := COALESCE((v_entry->>'pickup')::boolean, false);
    v_note := NULLIF(trim(v_entry->>'note'), '');

    IF v_shop IS NULL THEN
      RAISE EXCEPTION 'Une boutique du panier est manquante.';
    END IF;
    IF NULLIF(trim(v_entry->>'relay_id'), '') IS NOT NULL THEN
      RAISE EXCEPTION 'La livraison par relais VAlex n''est pas encore disponible.';
    END IF;
    IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) < 1
       OR jsonb_array_length(v_items) > 100 THEN
      RAISE EXCEPTION 'La liste des articles d''une boutique est invalide.';
    END IF;
    IF (
      SELECT COUNT(DISTINCT value->>'variant_id')
      FROM jsonb_array_elements(v_items)
    ) <> jsonb_array_length(v_items) THEN
      RAISE EXCEPTION 'Un article apparaît plusieurs fois dans une même boutique.';
    END IF;

    SELECT * INTO v_order
    FROM public.place_order(
      v_shop,
      v_items,
      CASE WHEN v_pickup THEN NULL ELSE p_address END,
      'online',
      NULL,
      v_note,
      v_pickup
    );

    IF v_order.order_id IS NULL THEN
      RAISE EXCEPTION 'La commande d''une boutique n''a pas pu être créée.';
    END IF;
    v_ids := array_append(v_ids, v_order.order_id);
  END LOOP;

  SELECT COALESCE(SUM(total_cents), 0)
    INTO v_total
  FROM public.orders
  WHERE id = ANY(v_ids);

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Le total de commande est invalide.';
  END IF;

  v_account := public.wallet_account_for(me);
  SELECT available_cents
    INTO v_balance_before
  FROM public.wallet_accounts
  WHERE id = v_account
  FOR UPDATE;

  IF COALESCE(v_balance_before, 0) < v_total THEN
    RAISE EXCEPTION 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
      ceil((v_total - COALESCE(v_balance_before, 0)) / 100.0);
  END IF;

  v_orders_snapshot := private.wallet_receipt_orders(v_ids, false);

  SELECT
    COALESCE(SUM((e.value->>'subtotal_cents')::bigint), 0),
    COALESCE(SUM((e.value->>'discount_cents')::bigint), 0),
    COALESCE(SUM((e.value->>'shipping_cents')::bigint), 0),
    COALESCE(SUM((e.value->>'platform_fee_cents')::bigint), 0),
    COALESCE(SUM((e.value->>'seller_blocked_cents')::bigint), 0)
  INTO v_subtotal, v_discount, v_shipping, v_platform_fee_total, v_seller_blocked_total
  FROM jsonb_array_elements(v_orders_snapshot) AS e(value);

  IF v_total <> v_seller_blocked_total + v_platform_fee_total THEN
    RAISE EXCEPTION 'La répartition du reçu ne correspond pas au débit acheteur.';
  END IF;

  SELECT
    NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
    p.phone
  INTO v_buyer_name, v_buyer_phone
  FROM public.profiles p
  WHERE p.id = me;

  v_receipt_details := jsonb_build_object(
    'buyer', jsonb_build_object('name', v_buyer_name, 'phone', v_buyer_phone),
    'payment_channel', 'Carte VAlex',
    'historical_snapshot', false,
    'summary', jsonb_build_object(
      'orders_count', jsonb_array_length(v_orders_snapshot),
      'subtotal_cents', v_subtotal,
      'discount_cents', v_discount,
      'shipping_cents', v_shipping,
      'total_cents', v_total,
      'platform_fee_cents', v_platform_fee_total,
      'seller_blocked_cents', v_seller_blocked_total
    ),
    'orders', v_orders_snapshot
  );

  INSERT INTO private.wallet_payment_receipts(
    id, buyer_id, idempotency_key, cart_hash, total_cents,
    balance_before_cents, balance_after_cents, details
  )
  VALUES (
    v_receipt_id, me, v_key, v_hash, v_total,
    v_balance_before, v_balance_before - v_total, v_receipt_details
  )
  RETURNING receipt_number INTO v_receipt_number;

  FOREACH v_id IN ARRAY v_ids LOOP
    SELECT * INTO o
    FROM public.orders
    WHERE id = v_id
    FOR UPDATE;

    SELECT s.owner_id, s.name
      INTO v_seller, v_shop_name
    FROM public.shops s
    WHERE s.id = o.shop_id;

    IF v_seller IS NULL THEN
      RAISE EXCEPTION 'Boutique sans propriétaire.';
    END IF;

    v_platform_fee := CASE
      WHEN o.delivered_by = 'valex'
        THEN LEAST(GREATEST(COALESCE(o.commission_cents, 0), 0), o.total_cents)
      ELSE 0
    END;
    v_seller_net := o.total_cents - v_platform_fee;

    v_ledger_id := private.wallet_order_pay_receipt(
      me, v_seller, o.id, o.total_cents,
      v_seller_net, v_platform_fee, o.number
    );
    v_ledger_ids := array_append(v_ledger_ids, v_ledger_id);

    UPDATE public.orders
    SET status = 'confirmed',
        payment_status = 'received',
        fulfillment_state = 'paid',
        paid_from_wallet = true,
        payment_ref = 'VAlex ' || v_receipt_number,
        wallet_receipt_id = v_receipt_id,
        updated_at = now()
    WHERE id = o.id;

    INSERT INTO public.wallet_holds(
      order_id, user_id, amount_cents, status,
      buyer_paid_cents, platform_fee_cents, receipt_id, ledger_transaction_id
    )
    VALUES (
      o.id, v_seller, v_seller_net, 'held',
      o.total_cents, v_platform_fee, v_receipt_id, v_ledger_id
    );

    SELECT * INTO o FROM public.orders WHERE id = v_id;

    INSERT INTO public.order_events(order_id, status, actor_id, note)
    VALUES (o.id, 'paid', me, 'Payée avec la Carte VAlex. Fonds vendeur et commission conservés en solde bloqué jusqu’à la confirmation de réception.');

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'order_id', o.id,
      'order_number', o.number,
      'shop_id', o.shop_id,
      'shop_name', v_shop_name,
      'total_cents', o.total_cents,
      'seller_blocked_cents', v_seller_net,
      'platform_fee_cents', v_platform_fee,
      'accept_by', o.accept_by,
      'receipt_id', v_receipt_id,
      'receipt_number', v_receipt_number
    ));
  END LOOP;

  -- Refresh the snapshot after the payment trigger has stamped the exact
  -- 24-hour acceptance deadline and the seller/platform holds were created.
  v_orders_snapshot := private.wallet_receipt_orders(v_ids, false);
  v_receipt_details := jsonb_set(v_receipt_details, '{orders}', v_orders_snapshot, true);

  SELECT available_cents
    INTO v_balance_after
  FROM public.wallet_accounts
  WHERE id = v_account;

  UPDATE private.wallet_payment_receipts
  SET balance_after_cents = v_balance_after,
      details = v_receipt_details,
      ledger_transaction_ids = v_ledger_ids
  WHERE id = v_receipt_id;

  v_result := jsonb_build_object(
    'ok', true,
    'orders', v_out,
    'total_cents', v_total,
    'balance_cents', v_balance_after,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'reused', false
  );

  INSERT INTO public.wallet_checkouts(buyer_id, idempotency_key, cart_hash, result, receipt_id)
  VALUES (me, v_key, v_hash, v_result, v_receipt_id);

  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION public.wallet_checkout(jsonb, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wallet_checkout(jsonb, uuid, text) TO authenticated, service_role;

-- Lecture d'un reçu uniquement par l'acheteur propriétaire.
CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_get(p_receipt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  r private.wallet_payment_receipts%rowtype;
  v_hold_count integer := 0;
  v_refunded_count integer := 0;
  v_refunded_cents bigint := 0;
  v_status text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour consulter ce reçu.';
  END IF;

  SELECT *
    INTO r
  FROM private.wallet_payment_receipts
  WHERE id = p_receipt_id;

  IF NOT FOUND OR r.buyer_id <> me THEN
    RAISE EXCEPTION 'Reçu introuvable.';
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE h.status = 'refunded'),
    COALESCE(SUM(COALESCE(h.buyer_paid_cents, h.amount_cents))
      FILTER (WHERE h.status = 'refunded'), 0)
  INTO v_hold_count, v_refunded_count, v_refunded_cents
  FROM public.wallet_holds h
  WHERE h.receipt_id = r.id;

  v_status := CASE
    WHEN v_hold_count > 0 AND v_refunded_count = v_hold_count THEN 'refunded'
    WHEN v_refunded_count > 0 THEN 'partially_refunded'
    ELSE r.status
  END;

  RETURN jsonb_build_object(
    'receipt_id', r.id,
    'receipt_number', r.receipt_number,
    'currency', r.currency,
    'payment_method', r.payment_method,
    'status', v_status,
    'total_cents', r.total_cents,
    'refunded_cents', v_refunded_cents,
    'balance_before_cents', r.balance_before_cents,
    'balance_after_cents', r.balance_after_cents,
    'details', r.details,
    'ledger_transaction_count', COALESCE(array_length(r.ledger_transaction_ids, 1), 0),
    'created_at', r.created_at
  );
END
$function$;

REVOKE ALL ON FUNCTION public.wallet_payment_receipt_get(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wallet_payment_receipt_get(uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.wallet_release_hold(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.wallet_release_hold(uuid, text) FROM service_role;

REVOKE ALL ON FUNCTION private.wallet_refund_order(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.wallet_refund_order(uuid, text) FROM service_role;



-- NatCash reste un paiement externe : le checkout groupé le permet désormais
-- uniquement pour Kobara, sans changer les autres fournisseurs.
DO $natcash_checkout_guards$
DECLARE
  v_sig text;
  v_signature regprocedure;
  v_definition text;
  v_updated text;
  v_guard text := 'p_method not in (''moncash'',''natcash'') or (p_provider=''kobara'' and p_method<>''moncash'')';
  v_signatures text[] := ARRAY[
    'public.checkout_group_create_v2(uuid[],text,text,text)',
    'public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_signatures LOOP
    v_signature := to_regprocedure(v_sig);
    IF v_signature IS NULL THEN
      RAISE EXCEPTION 'Fonction de paiement groupé absente : %.',v_sig;
    END IF;
    v_definition := pg_get_functiondef(v_signature);
    v_updated := regexp_replace(
      v_definition,
      'p_method[[:space:]]+not[[:space:]]+in[[:space:]]*\(''moncash''[[:space:]]*,[[:space:]]*''natcash''\)[[:space:]]+or[[:space:]]+\([[:space:]]*p_provider[[:space:]]*=[[:space:]]*''kobara''[[:space:]]+and[[:space:]]+p_method[[:space:]]*<>[[:space:]]*''moncash''[[:space:]]*\)',
      'p_method not in (''moncash'',''natcash'')',
      'g'
    );
    IF v_updated=v_definition AND position(v_guard IN v_definition)>0 THEN
      RAISE EXCEPTION 'Impossible de mettre à jour le blocage NatCash dans %.',v_signature;
    END IF;
    IF v_updated=v_definition AND position('p_provider=''kobara'' and p_method<>''moncash''' IN v_definition)>0 THEN
      RAISE EXCEPTION 'Le garde NatCash de % n’a pas été reconnu.',v_signature;
    END IF;
    IF v_updated<>v_definition THEN
      EXECUTE v_updated;
    END IF;
  END LOOP;
END
$natcash_checkout_guards$;

-- La réception confirmée libère aussi les retenues des commandes NatCash
-- (elles ne passent pas par le portefeuille acheteur).
DO $external_release_trigger$
BEGIN
  IF to_regprocedure('private.orders_wallet_release_trg()') IS NOT NULL THEN
    EXECUTE $function$
      CREATE OR REPLACE FUNCTION private.orders_wallet_release_trg()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path TO 'public', 'private', 'pg_temp'
      AS $body$
      BEGIN
        IF NEW.status::text = 'delivered'
           AND OLD.status::text IS DISTINCT FROM 'delivered'
           AND NOT EXISTS (
             SELECT 1 FROM public.disputes d
             WHERE d.order_id = NEW.id AND d.status IN ('open','under_review')
           ) THEN
          IF NEW.paid_from_wallet THEN
            PERFORM private.wallet_release_hold(NEW.id, 'Réception confirmée');
          ELSIF EXISTS (
            SELECT 1 FROM public.wallet_holds h
            WHERE h.order_id = NEW.id AND h.status = 'held'
          ) THEN
            PERFORM public.wallet_release_order(NEW.id, 'Réception confirmée');
          END IF;
        END IF;
        RETURN NULL;
      END
      $body$;
    $function$;
  END IF;
END
$external_release_trigger$;

-- Crée une fiche unique pour une recharge après écriture effective au portefeuille.
CREATE OR REPLACE FUNCTION private.wallet_topup_receipt_create(p_topup_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  t public.buyer_wallet_topups%rowtype;
  p public.profiles%rowtype;
  v_balance_after bigint;
  v_balance_before bigint;
  v_ledger_id uuid;
  v_receipt_id uuid;
  v_label text;
  v_details jsonb;
BEGIN
  SELECT * INTO t
  FROM public.buyer_wallet_topups
  WHERE id = p_topup_id
  FOR UPDATE;

  IF NOT FOUND OR t.status <> 'paid' THEN
    RETURN NULL;
  END IF;
  IF t.receipt_id IS NOT NULL THEN
    RETURN t.receipt_id;
  END IF;

  SELECT * INTO p FROM public.profiles WHERE id = t.user_id;
  SELECT available_cents INTO v_balance_after
  FROM public.wallet_accounts
  WHERE user_id = t.user_id;
  IF v_balance_after IS NULL THEN
    RAISE EXCEPTION 'Portefeuille acheteur introuvable pour le reçu.';
  END IF;

  v_balance_before := v_balance_after - t.net_amount_cents;
  IF v_balance_before < 0 THEN
    RAISE EXCEPTION 'Le solde antérieur du reçu ne peut pas être négatif.';
  END IF;

  SELECT id INTO v_ledger_id
  FROM public.ledger_transactions
  WHERE idempotency_key = 'buyer-wallet-post:kobara-topup:' || t.id::text;

  v_label := CASE t.method
    WHEN 'card' THEN 'Carte bancaire via Kobara'
    WHEN 'natcash' THEN 'NatCash'
    ELSE 'MonCash'
  END;

  v_details := jsonb_build_object(
    'buyer', jsonb_build_object(
      'name', NULLIF(trim(concat_ws(' ',p.first_name,p.last_name)),''),
      'phone', p.phone
    ),
    'payment_channel', v_label,
    'transaction_type', 'wallet_topup',
    'summary', jsonb_build_object(
      'amount_cents', t.amount_cents,
      'valex_fee_cents', t.fee_cents,
      'charge_amount_cents', t.charge_amount_cents,
      'net_amount_cents', t.net_amount_cents,
      'provider_fee_minor', t.provider_fee_minor,
      'provider_currency', COALESCE(t.provider_currency,'HTG'),
      'total_cents', t.charge_amount_cents
    ),
    'topup', jsonb_build_object(
      'topup_id', t.id,
      'amount_cents', t.amount_cents,
      'valex_fee_cents', t.fee_cents,
      'charge_amount_cents', t.charge_amount_cents,
      'net_amount_cents', t.net_amount_cents,
      'provider', t.provider,
      'provider_payment_id', t.provider_payment_id,
      'provider_reference', t.provider_reference,
      'provider_currency', COALESCE(t.provider_currency,'HTG'),
      'provider_amount_minor', t.provider_amount_minor,
      'provider_fee_minor', t.provider_fee_minor,
      'provider_net_minor', t.provider_net_minor,
      'exchange_rate_htg_per_usd', t.exchange_rate_htg_per_usd
    )
  );

  INSERT INTO private.wallet_payment_receipts(
    buyer_id,idempotency_key,cart_hash,currency,payment_method,status,total_cents,
    balance_before_cents,balance_after_cents,details,ledger_transaction_ids,
    provider,provider_payment_id,provider_reference,provider_currency,
    provider_amount_minor,provider_fee_minor,provider_net_minor,exchange_rate_htg_per_usd
  )
  VALUES (
    t.user_id,
    'wallet-topup:' || t.id::text,
    md5(t.id::text || ':' || t.user_id::text),
    'HTG',
    t.method,
    'paid',
    t.charge_amount_cents,
    v_balance_before,
    v_balance_after,
    v_details,
    CASE WHEN v_ledger_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[v_ledger_id] END,
    COALESCE(t.provider,'kobara'),
    t.provider_payment_id,
    t.provider_reference,
    COALESCE(t.provider_currency,'HTG'),
    t.provider_amount_minor,
    t.provider_fee_minor,
    t.provider_net_minor,
    t.exchange_rate_htg_per_usd
  )
  ON CONFLICT (buyer_id,idempotency_key) DO NOTHING
  RETURNING id INTO v_receipt_id;

  IF v_receipt_id IS NULL THEN
    SELECT id INTO v_receipt_id
    FROM private.wallet_payment_receipts
    WHERE buyer_id=t.user_id AND idempotency_key='wallet-topup:' || t.id::text;
  END IF;

  UPDATE public.buyer_wallet_topups
  SET receipt_id = v_receipt_id
  WHERE id = t.id AND receipt_id IS NULL;

  RETURN COALESCE((SELECT receipt_id FROM public.buyer_wallet_topups WHERE id=t.id),v_receipt_id);
END
$function$;

REVOKE ALL ON FUNCTION private.wallet_topup_receipt_create(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- L'événement Kobara est traité par la fonction historique puis une fiche
-- comptable immuable est attachée à la recharge.
CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle_with_receipt(
  p_topup_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_reference text,
  p_method text,
  p_amount_cents bigint,
  p_provider text DEFAULT 'kobara',
  p_provider_currency text DEFAULT 'HTG',
  p_provider_amount_minor bigint DEFAULT NULL,
  p_provider_fee_minor bigint DEFAULT NULL,
  p_provider_net_minor bigint DEFAULT NULL,
  p_exchange_rate_htg_per_usd numeric DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_result text;
BEGIN
  v_result := public.buyer_wallet_topup_settle(
    p_topup_id,p_environment,p_event_id,p_event_type,p_payment_id,
    p_reference,p_method,p_amount_cents,p_provider
  );

  IF p_event_type = 'payment.succeeded' THEN
    UPDATE public.buyer_wallet_topups
    SET provider_currency = upper(p_provider_currency),
        provider_amount_minor = p_provider_amount_minor,
        provider_fee_minor = p_provider_fee_minor,
        provider_net_minor = p_provider_net_minor,
        exchange_rate_htg_per_usd = p_exchange_rate_htg_per_usd
    WHERE id = p_topup_id AND status = 'paid';

    PERFORM private.wallet_topup_receipt_create(p_topup_id);
  END IF;
  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_topup_settle_with_receipt(
  uuid,text,text,text,text,text,text,bigint,text,text,bigint,bigint,bigint,numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_topup_settle_with_receipt(
  uuid,text,text,text,text,text,text,bigint,text,text,bigint,bigint,bigint,numeric
) TO service_role;

-- Règlement carte : la devise du processeur peut être USD, mais le portefeuille
-- est toujours crédité du net HTG enregistré lors de la création de la recharge.
CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle_card(
  p_topup_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_reference text,
  p_currency text,
  p_amount_minor bigint,
  p_fee_minor bigint,
  p_net_minor bigint,
  p_original_quote_cents bigint,
  p_exchange_rate_htg_per_usd numeric
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  t public.buyer_wallet_topups%rowtype;
  v_status text;
BEGIN
  IF p_event_id IS NULL OR length(trim(p_event_id)) < 4 THEN
    RAISE EXCEPTION 'Événement de paiement carte invalide.';
  END IF;

  SELECT * INTO t
  FROM public.buyer_wallet_topups
  WHERE id=p_topup_id
  FOR UPDATE;

  IF NOT FOUND OR t.method <> 'card' OR t.provider <> 'kobara'
     OR t.environment <> p_environment
     OR (t.provider_payment_id IS NOT NULL AND t.provider_payment_id <> p_payment_id) THEN
    RAISE EXCEPTION 'Le paiement carte ne correspond pas à la recharge.';
  END IF;

  IF t.status='paid' THEN
    RETURN 'duplicate_paid';
  END IF;
  IF t.status='failed' AND t.provider_event_id IS NULL
     AND t.provider_payment_id IS NOT NULL AND p_event_type='payment.succeeded' THEN
    NULL;
  ELSIF t.status NOT IN ('created','pending','review') THEN
    RETURN t.status;
  END IF;

  IF p_event_type='payment.failed' THEN
    UPDATE public.buyer_wallet_topups SET status='failed',provider_event_id=p_event_id
    WHERE id=t.id;
    RETURN 'failed';
  END IF;
  IF p_event_type='payment.expired' THEN
    UPDATE public.buyer_wallet_topups SET status='expired',provider_event_id=p_event_id
    WHERE id=t.id;
    RETURN 'expired';
  END IF;
  IF p_event_type <> 'payment.succeeded' THEN
    RETURN 'ignored';
  END IF;

  IF p_original_quote_cents IS NULL OR p_original_quote_cents <> t.charge_amount_cents THEN
    RAISE EXCEPTION 'Le devis HTG initial ne correspond pas à la recharge.';
  END IF;
  IF upper(p_currency)='USD' THEN
    IF p_exchange_rate_htg_per_usd IS NULL
       OR p_exchange_rate_htg_per_usd <= 0
       OR p_exchange_rate_htg_per_usd > 1000 THEN
      RAISE EXCEPTION 'Le taux USD/HTG du paiement carte est invalide.';
    END IF;
    IF p_amount_minor IS NULL OR p_amount_minor <= 0
       OR abs(round(p_amount_minor::numeric*p_exchange_rate_htg_per_usd)-t.charge_amount_cents) > 1 THEN
      RAISE EXCEPTION 'Le montant USD confirmé ne correspond pas au devis HTG verrouillé.';
    END IF;
  ELSIF upper(p_currency)='HTG' THEN
    IF p_amount_minor IS NULL OR p_amount_minor <> t.charge_amount_cents THEN
      RAISE EXCEPTION 'Le montant HTG confirmé ne correspond pas au devis initial.';
    END IF;
    IF p_exchange_rate_htg_per_usd IS NOT NULL THEN
      RAISE EXCEPTION 'Un taux de conversion ne doit pas être fourni pour un règlement HTG.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Devise de règlement carte non prise en charge.';
  END IF;

  IF p_fee_minor IS NULL OR p_net_minor IS NULL
     OR p_fee_minor < 0 OR p_net_minor < 0
     OR p_fee_minor + p_net_minor <> p_amount_minor THEN
    RAISE EXCEPTION 'Frais et net du règlement carte incohérents.';
  END IF;

  PERFORM public.buyer_wallet_post(
    t.user_id,
    'kobara-topup:' || t.id::text,
    'topup',
    t.net_amount_cents,
    'wallet_funding',
    t.id::text,
    'kobara',
    p_event_id,
    'Recharge carte confirmée ; net crédité en HTG après frais VAlex'
  );

  UPDATE public.buyer_wallet_topups
  SET status='paid',
      provider_event_id=p_event_id,
      provider_reference=COALESCE(provider_reference,p_reference),
      provider_currency=upper(p_currency),
      provider_amount_minor=p_amount_minor,
      provider_fee_minor=p_fee_minor,
      provider_net_minor=p_net_minor,
      exchange_rate_htg_per_usd=p_exchange_rate_htg_per_usd,
      paid_at=now()
  WHERE id=t.id;

  PERFORM private.wallet_topup_receipt_create(t.id);
  RETURN 'paid';
END
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_topup_settle_card(
  uuid,text,text,text,text,text,text,bigint,bigint,bigint,bigint,numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_topup_settle_card(
  uuid,text,text,text,text,text,text,bigint,bigint,bigint,bigint,numeric
) TO service_role;

-- Le remboursement NatCash/MonCash externe est reflété dans la fiche groupée.
CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_get(p_receipt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  r private.wallet_payment_receipts%rowtype;
  v_hold_count integer := 0;
  v_refunded_count integer := 0;
  v_refunded_cents bigint := 0;
  v_order_count integer := 0;
  v_order_refunded_count integer := 0;
  v_order_refunded_cents bigint := 0;
  v_status text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour consulter ce reçu.';
  END IF;
  SELECT * INTO r FROM private.wallet_payment_receipts WHERE id=p_receipt_id;
  IF NOT FOUND OR r.buyer_id<>me THEN RAISE EXCEPTION 'Reçu introuvable.'; END IF;

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE h.status='refunded'),
         COALESCE(SUM(COALESCE(h.buyer_paid_cents,h.amount_cents))
           FILTER (WHERE h.status='refunded'),0)
    INTO v_hold_count,v_refunded_count,v_refunded_cents
  FROM public.wallet_holds h WHERE h.receipt_id=r.id;

  SELECT COUNT(*),COUNT(*) FILTER (WHERE o.payment_status='refunded'),
         COALESCE(SUM(o.total_cents) FILTER (WHERE o.payment_status='refunded'),0)
    INTO v_order_count,v_order_refunded_count,v_order_refunded_cents
  FROM public.orders o WHERE o.wallet_receipt_id=r.id;

  IF r.payment_method IN ('natcash','moncash') THEN
    v_refunded_cents := v_order_refunded_cents;
  END IF;

  IF r.payment_method='valex_wallet' THEN
    v_status := CASE
      WHEN v_hold_count>0 AND v_refunded_count=v_hold_count THEN 'refunded'
      WHEN v_refunded_count>0 THEN 'partially_refunded'
      ELSE r.status END;
  ELSIF r.payment_method IN ('natcash','moncash') AND v_order_count>0 THEN
    v_status := CASE
      WHEN v_order_refunded_count=v_order_count THEN 'refunded'
      WHEN v_order_refunded_count>0 THEN 'partially_refunded'
      ELSE r.status END;
  ELSE
    v_status := r.status;
  END IF;

  RETURN jsonb_build_object(
    'receipt_id',r.id,'receipt_number',r.receipt_number,'currency',r.currency,
    'payment_method',r.payment_method,'status',v_status,'total_cents',r.total_cents,
    'refunded_cents',v_refunded_cents,'balance_before_cents',r.balance_before_cents,
    'balance_after_cents',r.balance_after_cents,'details',r.details,
    'provider',r.provider,'provider_payment_id',r.provider_payment_id,
    'provider_reference',r.provider_reference,'provider_currency',r.provider_currency,
    'provider_amount_minor',r.provider_amount_minor,'provider_fee_minor',r.provider_fee_minor,
    'provider_net_minor',r.provider_net_minor,
    'exchange_rate_htg_per_usd',r.exchange_rate_htg_per_usd,
    'ledger_transaction_count',COALESCE(array_length(r.ledger_transaction_ids,1),0),
    'created_at',r.created_at
  );
END
$function$;

REVOKE ALL ON FUNCTION public.wallet_payment_receipt_get(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wallet_payment_receipt_get(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_group_get(p_checkout_group_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public','private','pg_temp'
AS $function$
DECLARE
  me uuid:=auth.uid();
  v_receipt uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous pour consulter ce reçu.'; END IF;
  SELECT receipt_id INTO v_receipt
  FROM public.checkout_groups
  WHERE id=p_checkout_group_id AND buyer_id=me AND status='paid';
  IF v_receipt IS NULL THEN RAISE EXCEPTION 'Reçu introuvable.'; END IF;
  RETURN v_receipt;
END
$function$;

REVOKE ALL ON FUNCTION public.wallet_payment_receipt_group_get(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.wallet_payment_receipt_group_get(uuid) TO authenticated;

-- Confirmation de NatCash : le règlement historique écrit les fonds en solde
-- bloqué ; ce wrapper ajoute une fiche unique au même commit.
CREATE OR REPLACE FUNCTION public.checkout_group_settle_with_receipt(
  p_checkout_group_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_provider_reference text,
  p_method text,
  p_currency text,
  p_amount_cents bigint,
  p_fee_cents bigint,
  p_net_cents bigint
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','private','pg_temp'
AS $function$
DECLARE
  g public.checkout_groups%rowtype;
  v_result text;
  v_order_ids uuid[];
  v_snapshot jsonb;
  v_details jsonb;
  v_buyer_name text;
  v_buyer_phone text;
  v_subtotal bigint;
  v_discount bigint;
  v_shipping bigint;
  v_valex_fee bigint;
  v_provider_fee bigint;
  v_seller_blocked bigint;
  v_receipt_id uuid;
  v_receipt_number text;
  v_ledger_ids uuid[];
BEGIN
  SELECT * INTO g FROM public.checkout_groups
  WHERE id=p_checkout_group_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Groupe de paiement introuvable.'; END IF;

  v_result:=public.checkout_group_settle(
    p_checkout_group_id,p_environment,p_event_id,p_event_type,p_payment_id,
    p_provider_reference,p_method,p_currency,p_amount_cents,p_fee_cents,p_net_cents
  );

  SELECT * INTO g FROM public.checkout_groups WHERE id=p_checkout_group_id FOR UPDATE;
  IF g.status<>'paid' OR g.method<>'natcash' OR g.provider<>'kobara' THEN
    RETURN v_result;
  END IF;
  IF g.receipt_id IS NOT NULL THEN RETURN v_result; END IF;

  SELECT array_agg(c.order_id ORDER BY o.created_at,o.id)
  INTO v_order_ids
  FROM public.checkout_group_orders c
  JOIN public.orders o ON o.id=c.order_id
  WHERE c.checkout_group_id=g.id;
  IF COALESCE(array_length(v_order_ids,1),0)=0 THEN
    RAISE EXCEPTION 'Aucune commande associée au paiement NatCash.';
  END IF;

  v_snapshot:=private.wallet_receipt_orders(v_order_ids,false);

  SELECT
    COALESCE(SUM((e.value->>'subtotal_cents')::bigint),0),
    COALESCE(SUM((e.value->>'discount_cents')::bigint),0),
    COALESCE(SUM((e.value->>'shipping_cents')::bigint),0),
    COALESCE(SUM(CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END),0),
    COALESCE(SUM(o.total_cents-h.amount_cents-
      CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END),0),
    COALESCE(SUM(h.amount_cents),0)
  INTO v_subtotal,v_discount,v_shipping,v_valex_fee,v_provider_fee,v_seller_blocked
  FROM jsonb_array_elements(v_snapshot) e
  JOIN public.orders o ON o.id=(e.value->>'order_id')::uuid
  JOIN public.wallet_holds h ON h.order_id=o.id;

  IF v_seller_blocked+v_valex_fee+v_provider_fee<>g.amount_cents
     OR v_provider_fee<>p_fee_cents THEN
    RAISE EXCEPTION 'Répartition du reçu NatCash incohérente avec le paiement ou les frais Kobara confirmés.';
  END IF;

  SELECT NULLIF(trim(concat_ws(' ',p.first_name,p.last_name)),''),
         p.phone
  INTO v_buyer_name,v_buyer_phone
  FROM public.profiles p WHERE p.id=g.buyer_id;

  SELECT COALESCE(array_agg(lt.id),'{}'::uuid[])
  INTO v_ledger_ids
  FROM public.ledger_transactions lt
  WHERE lt.idempotency_key = ANY(
    ARRAY(SELECT 'sale:kobara:'||x::text FROM unnest(v_order_ids) x)
  );

  v_receipt_id:=gen_random_uuid();
  v_details:=jsonb_build_object(
    'buyer',jsonb_build_object('name',v_buyer_name,'phone',v_buyer_phone),
    'payment_channel','NatCash',
    'historical_snapshot',false,
    'summary',jsonb_build_object(
      'orders_count',jsonb_array_length(v_snapshot),
      'subtotal_cents',v_subtotal,'discount_cents',v_discount,
      'shipping_cents',v_shipping,'total_cents',g.amount_cents,
      'platform_fee_cents',v_valex_fee,'provider_fee_cents',v_provider_fee,
      'seller_blocked_cents',v_seller_blocked
    ),
    'orders',v_snapshot,
    'provider_settlement',jsonb_build_object(
      'provider','kobara','method','natcash','payment_id',p_payment_id,
      'reference',p_provider_reference,'currency',p_currency,
      'amount_cents',p_amount_cents,'fee_cents',p_fee_cents,'net_cents',p_net_cents
    )
  );

  -- Remplace les montants vendeur et les frais par boutique avec les montants
  -- réellement inscrits dans les retenues après règlement Kobara.
  SELECT COALESCE(jsonb_agg(
    e.value || jsonb_build_object(
      'seller_blocked_cents',h.amount_cents,
      'platform_fee_cents',CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END,
      'provider_fee_cents',o.total_cents-h.amount_cents-
        CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END
    ) ORDER BY o.created_at,o.id
  ),'[]'::jsonb)
  INTO v_snapshot
  FROM jsonb_array_elements(v_snapshot) e
  JOIN public.orders o ON o.id=(e.value->>'order_id')::uuid
  JOIN public.wallet_holds h ON h.order_id=o.id;

  v_details:=jsonb_set(v_details,'{orders}',v_snapshot,true);

  INSERT INTO private.wallet_payment_receipts(
    id,buyer_id,idempotency_key,cart_hash,currency,payment_method,status,total_cents,
    details,ledger_transaction_ids,provider,provider_payment_id,provider_reference,
    provider_currency,provider_amount_minor,provider_fee_minor,provider_net_minor
  )
  VALUES(
    v_receipt_id,g.buyer_id,'kobara-natcash-group:'||g.id::text,
    md5(g.id::text||':'||g.buyer_id::text),'HTG','natcash','paid',g.amount_cents,
    v_details,v_ledger_ids,'kobara',g.provider_payment_id,COALESCE(g.provider_reference,p_provider_reference),
    'HTG',p_amount_cents,p_fee_cents,p_net_cents
  )
  RETURNING receipt_number INTO v_receipt_number;

  UPDATE public.checkout_groups SET receipt_id=v_receipt_id WHERE id=g.id;
  UPDATE public.orders SET wallet_receipt_id=v_receipt_id
  WHERE id=ANY(v_order_ids);
  UPDATE public.wallet_holds h
  SET receipt_id=v_receipt_id,
      buyer_paid_cents=h.amount_cents+
        CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END+
        (o.total_cents-h.amount_cents-
          CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END),
      platform_fee_cents=CASE WHEN o.delivered_by='valex' THEN COALESCE(o.commission_cents,0) ELSE 0 END,
      ledger_transaction_id=lt.id
  FROM public.orders o
  LEFT JOIN public.ledger_transactions lt
    ON lt.idempotency_key='sale:kobara:'||o.id::text
  WHERE h.order_id=o.id AND o.id=ANY(v_order_ids);

  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION public.checkout_group_settle_with_receipt(
  uuid,text,text,text,text,text,text,text,bigint,bigint,bigint
) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_group_settle_with_receipt(
  uuid,text,text,text,text,text,text,text,bigint,bigint,bigint
) TO service_role;



-- NatCash is supported by Kobara for new order checkouts.
-- Tranzak remains available only for historical MonCash compatibility.
CREATE OR REPLACE FUNCTION public.checkout_group_create_v2(p_order_ids uuid[], p_method text, p_idempotency_key text, p_provider text)
 RETURNS TABLE(checkout_group_id uuid, amount_cents bigint, status text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid:=auth.uid(); ord record; n integer:=0; total bigint:=0;
  existing public.checkout_groups%rowtype; new_group uuid;
  matched integer:=0; existing_count integer:=0; v_environment text;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  if p_provider not in ('kobara','tranzak') then raise exception 'Prestataire de paiement invalide.'; end if;
  if p_method not in ('moncash','natcash') or (p_provider='tranzak' and p_method<>'moncash') then raise exception 'Moyen de paiement indisponible pour ce prestataire.'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key))<16 or length(trim(p_idempotency_key))>120 then raise exception 'Clé de paiement invalide.'; end if;
  if p_order_ids is null or cardinality(p_order_ids)<1 or cardinality(p_order_ids)>10 then raise exception 'Le panier doit contenir entre 1 et 10 commandes boutique.'; end if;
  if cardinality(p_order_ids)<>(select count(distinct x) from unnest(p_order_ids) x) then raise exception 'La liste contient des commandes répétées.'; end if;
  if coalesce((select value from public.app_settings where key='online_pay'),'off')<>'on' then raise exception 'Le paiement VAlex est temporairement indisponible.'; end if;
  select mode into v_environment from public.payment_providers where code=p_provider and active;
  if v_environment is null then raise exception 'Kobara n’est pas encore activé.'; end if;
  if v_environment not in ('test','live') then raise exception 'Environnement Kobara invalide.'; end if;
  select * into existing from public.checkout_groups g where g.buyer_id=me and g.idempotency_key=trim(p_idempotency_key) for update;
  if existing.id is not null then
    select count(*) into matched from public.checkout_group_orders x where x.checkout_group_id=existing.id and x.order_id=any(p_order_ids);
    select count(*) into existing_count from public.checkout_group_orders x where x.checkout_group_id=existing.id;
    if matched<>cardinality(p_order_ids) or existing_count<>cardinality(p_order_ids) or existing.provider<>p_provider or existing.method<>p_method or existing.environment<>v_environment then
      raise exception 'Cette clé de paiement est déjà liée à un autre panier ou environnement.';
    end if;
    return query select existing.id,existing.amount_cents,existing.status,existing.expires_at; return;
  end if;
  for ord in select o.id,o.buyer_id,o.payment_method,o.payment_status,o.status,o.total_cents
    from public.orders o where o.id=any(p_order_ids) order by o.id for update
  loop
    n:=n+1;
    if ord.buyer_id<>me then raise exception 'Une commande ne vous appartient pas.'; end if;
    if ord.payment_method<>'online' then raise exception 'Toutes les commandes doivent utiliser le paiement VAlex.'; end if;
    if ord.payment_status not in ('unpaid','pending') then raise exception 'Une commande n’est plus payable.'; end if;
    if ord.status in ('cancelled','delivered') then raise exception 'Une commande est annulée ou déjà livrée.'; end if;
    if ord.total_cents<=0 then raise exception 'Montant de commande invalide.'; end if;
    if exists(select 1 from public.checkout_group_orders x where x.order_id=ord.id) then raise exception 'Une commande appartient déjà à un paiement groupé.'; end if;
    total:=total+ord.total_cents;
  end loop;
  if n<>cardinality(p_order_ids) then raise exception 'Une commande est introuvable.'; end if;
  if total<=0 then raise exception 'Montant total invalide.'; end if;
  insert into public.checkout_groups(buyer_id,provider,method,currency,amount_cents,idempotency_key,status,environment)
    values(me,p_provider,p_method,'HTG',total,trim(p_idempotency_key),'created',v_environment) returning id into new_group;
  insert into public.checkout_group_orders(checkout_group_id,order_id,amount_cents)
    select new_group,o.id,o.total_cents from public.orders o where o.id=any(p_order_ids);
  return query select g.id,g.amount_cents,g.status,g.expires_at from public.checkout_groups g where g.id=new_group;
end;
$function$;
CREATE OR REPLACE FUNCTION public.checkout_place_order_group_v2(p_orders jsonb, p_address uuid, p_method text, p_idempotency_key text, p_provider text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid();
  v_environment text;
  v_existing public.checkout_groups%rowtype;
  v_group record;
  v_entry jsonb;
  v_shop uuid;
  v_items jsonb;
  v_pickup boolean;
  v_relay uuid;
  v_note text;
  v_order record;
  v_order_ids uuid[] := '{}'::uuid[];
  v_orders jsonb := '[]'::jsonb;
  v_shop_ids uuid[] := '{}'::uuid[];
  v_count integer := 0;
  v_item_count integer := 0;
  v_hash text;
  v_total bigint := 0;
begin
  if me is null then
    raise exception 'Connectez-vous pour commander.';
  end if;

  perform private.take_limit('checkout_place_order_group',10,interval '10 minutes');

  if p_provider not in ('kobara','tranzak') then raise exception 'Prestataire de paiement invalide.'; end if;
  if p_method not in ('moncash','natcash') or (p_provider='tranzak' and p_method<>'moncash') then
    raise exception 'Moyen de paiement indisponible pour ce prestataire.';
  end if;

  if p_idempotency_key is null
     or length(trim(p_idempotency_key)) < 16
     or length(trim(p_idempotency_key)) > 120 then
    raise exception 'Clé de commande invalide.';
  end if;

  if p_orders is null
     or jsonb_typeof(p_orders) <> 'array'
     or jsonb_array_length(p_orders) < 1
     or jsonb_array_length(p_orders) > 10 then
    raise exception 'Le panier doit contenir entre 1 et 10 boutiques.';
  end if;

  if coalesce((select value from public.app_settings where key='online_pay'),'off') <> 'on' then
    raise exception 'Le paiement central VAlex est temporairement indisponible.';
  end if;

  select mode into v_environment
  from public.payment_providers
  where code=p_provider and active=true;

  if v_environment is null or v_environment not in ('test','live') then
    raise exception 'Le paiement Kobara n’est pas encore activé.';
  end if;

  if exists(select 1 from public.profiles where id=me and is_blocked) then
    raise exception 'Ce compte ne peut pas passer de commande.';
  end if;

  v_hash := md5(p_orders::text);

  select * into v_existing
  from public.checkout_groups
  where buyer_id=me and idempotency_key=trim(p_idempotency_key)
  for update;

  if v_existing.id is not null then
    if v_existing.provider <> p_provider
       or v_existing.method <> p_method
       or v_existing.environment <> v_environment
       or coalesce(v_existing.metadata->>'cart_hash','') <> v_hash then
      raise exception 'Cette clé a déjà été utilisée pour un autre panier.';
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'order_id',o.id,
      'order_number',o.number,
      'shop_id',o.shop_id,
      'shop_name',s.name,
      'total_cents',o.total_cents,
      'status',o.status
    ) order by o.created_at,o.id),'[]'::jsonb),
    coalesce(sum(o.total_cents),0)
    into v_orders,v_total
    from public.checkout_group_orders c
    join public.orders o on o.id=c.order_id
    join public.shops s on s.id=o.shop_id
    where c.checkout_group_id=v_existing.id;

    return jsonb_build_object(
      'checkout_group_id',v_existing.id,
      'amount_cents',v_existing.amount_cents,
      'status',v_existing.status,
      'expires_at',v_existing.expires_at,
      'environment',v_existing.environment,
      'method',v_existing.method,
      'orders',v_orders,
      'reused',true
    );
  end if;

  -- Prevent duplicate shops and duplicate variants within each shop payload.
  if (
    select count(*) from (
      select value->>'shop_id' as shop_id
      from jsonb_array_elements(p_orders)
      group by value->>'shop_id'
    ) q
  ) <> jsonb_array_length(p_orders) then
    raise exception 'Une boutique apparaît plusieurs fois dans le panier.';
  end if;

  for v_entry in
    select value from jsonb_array_elements(p_orders)
  loop
    v_count := v_count + 1;

    if jsonb_typeof(v_entry) <> 'object' then
      raise exception 'Une ligne de commande est invalide.';
    end if;

    v_shop := nullif(trim(v_entry->>'shop_id'),'')::uuid;
    v_items := v_entry->'items';
    v_pickup := coalesce((v_entry->>'pickup')::boolean,false);
    v_relay := nullif(trim(v_entry->>'relay_id'),'')::uuid;
    v_note := nullif(trim(v_entry->>'note'),'');

    if v_shop is null then
      raise exception 'Une boutique du panier est manquante.';
    end if;

    if jsonb_typeof(v_items) <> 'array'
       or jsonb_array_length(v_items) < 1
       or jsonb_array_length(v_items) > 100 then
      raise exception 'La liste des articles d’une boutique est invalide.';
    end if;

    if (
      select count(*) from (
        select value->>'variant_id' as variant_id
        from jsonb_array_elements(v_items)
        group by value->>'variant_id'
      ) q
    ) <> jsonb_array_length(v_items) then
      raise exception 'Un article apparaît plusieurs fois dans une même boutique.';
    end if;

    -- The legacy order function is only called from this transaction.
    select * into v_order
    from public.place_order(
      v_shop,
      v_items,
      case when v_pickup then null else p_address end,
      'online',
      null,
      v_note,
      v_pickup
    );

    if v_order.order_id is null then
      raise exception 'La commande d’une boutique n’a pas pu être créée.';
    end if;

    if v_relay is not null then
      if v_pickup then
        raise exception 'Choisissez soit le retrait, soit un relais VAlex.';
      end if;
      perform public.order_use_relay(v_order.order_id,v_relay);
    end if;

    v_order_ids := array_append(v_order_ids,v_order.order_id);
    v_shop_ids := array_append(v_shop_ids,v_shop);
  end loop;

  if cardinality(v_order_ids) <> jsonb_array_length(p_orders) then
    raise exception 'Toutes les commandes du panier n’ont pas été créées.';
  end if;

  -- This creates one single checkout for all shop orders. If this call fails,
  -- Postgres rolls back every order, stock change and relay update above.
  select * into v_group
  from public.checkout_group_create_v2(
    v_order_ids,
    p_method,
    trim(p_idempotency_key),
    p_provider
  );

  update public.checkout_groups
  set metadata=coalesce(metadata,'{}'::jsonb) ||
    jsonb_build_object(
      'cart_hash',v_hash,
      'shop_count',cardinality(v_shop_ids),
      'order_count',cardinality(v_order_ids)
    ),
    updated_at=now()
  where id=v_group.checkout_group_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,
    'order_number',o.number,
    'shop_id',o.shop_id,
    'shop_name',s.name,
    'total_cents',o.total_cents,
    'status',o.status
  ) order by o.created_at,o.id),'[]'::jsonb),
  coalesce(sum(o.total_cents),0)
  into v_orders,v_total
  from public.checkout_group_orders c
  join public.orders o on o.id=c.order_id
  join public.shops s on s.id=o.shop_id
  where c.checkout_group_id=v_group.checkout_group_id;

  if v_total <> v_group.amount_cents then
    raise exception 'Le total groupé ne correspond pas aux commandes.';
  end if;

  return jsonb_build_object(
    'checkout_group_id',v_group.checkout_group_id,
    'amount_cents',v_group.amount_cents,
    'status',v_group.status,
    'expires_at',v_group.expires_at,
    'environment',v_environment,
    'method',p_method,
    'orders',v_orders,
    'reused',false
  );
end;
$function$;

COMMIT;
