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

COMMIT;
