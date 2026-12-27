\set ON_ERROR_STOP on

DO $history$
DECLARE
  v_receipt record;
  v_order jsonb;
  v_item jsonb;
  v_balance bigint;
BEGIN
  SELECT r.*, c.result AS checkout_result
    INTO v_receipt
  FROM private.wallet_payment_receipts r
  JOIN public.wallet_checkouts c ON c.receipt_id = r.id
  WHERE c.id = '00000000-0000-0000-0000-000000000031';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The successful historical checkout was not backfilled.';
  END IF;
  IF v_receipt.total_cents <> 3500
     OR v_receipt.balance_before_cents <> 10000
     OR v_receipt.balance_after_cents <> 6500 THEN
    RAISE EXCEPTION 'Historical receipt totals/balances are incorrect: %', row_to_json(v_receipt);
  END IF;
  IF v_receipt.receipt_number NOT LIKE 'VX-REC-%' THEN
    RAISE EXCEPTION 'Receipt number format is invalid: %', v_receipt.receipt_number;
  END IF;
  IF v_receipt.details->>'historical_snapshot' <> 'true' THEN
    RAISE EXCEPTION 'Historical receipt was not marked as a historical snapshot.';
  END IF;

  v_order := v_receipt.details->'orders'->0;
  IF v_order->>'order_number' <> 'VX-CI-HISTORY'
     OR (v_order->>'accept_by')::timestamptz <> '2026-12-21 09:05:00-05'::timestamptz
     OR (v_order->>'seller_blocked_cents')::bigint <> 3500
     OR (v_order->>'platform_fee_cents')::bigint <> 0 THEN
    RAISE EXCEPTION 'Historical order snapshot is not faithful: %', v_order;
  END IF;

  v_item := v_order->'items'->0;
  IF v_item->>'title' <> 'Article historique test'
     OR (v_item->>'quantity')::integer <> 2
     OR (v_item->>'line_total_cents')::bigint <> 3000 THEN
    RAISE EXCEPTION 'Historical receipt item snapshot is incorrect: %', v_item;
  END IF;

  IF (v_receipt.checkout_result->>'receipt_id')::uuid <> v_receipt.id
     OR v_receipt.checkout_result->>'receipt_number' <> v_receipt.receipt_number THEN
    RAISE EXCEPTION 'Historical checkout result was not linked to its receipt.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id = '00000000-0000-0000-0000-000000000021'
      AND wallet_receipt_id = v_receipt.id
      AND payment_ref = 'VAlex ' || v_receipt.receipt_number
  ) THEN
    RAISE EXCEPTION 'Historical order was not linked to its receipt.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.wallet_holds
    WHERE order_id = '00000000-0000-0000-0000-000000000021'
      AND receipt_id = v_receipt.id
      AND buyer_paid_cents = 3500
      AND platform_fee_cents = 0
  ) THEN
    RAISE EXCEPTION 'Historical wallet hold was not linked correctly.';
  END IF;

  SELECT available_cents INTO v_balance
  FROM public.wallet_accounts
  WHERE user_id = '00000000-0000-0000-0000-000000000001';
  IF v_balance <> 50000 THEN
    RAISE EXCEPTION 'Backfill unexpectedly modified the buyer wallet balance: %', v_balance;
  END IF;
END;
$history$;

DO $privileges$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.wallet_payment_receipts'::regclass) THEN
    RAISE EXCEPTION 'Receipt table RLS is not enabled.';
  END IF;
  IF has_table_privilege('anon', 'private.wallet_payment_receipts', 'SELECT')
     OR has_table_privilege('authenticated', 'private.wallet_payment_receipts', 'SELECT')
     OR has_table_privilege('service_role', 'private.wallet_payment_receipts', 'SELECT') THEN
    RAISE EXCEPTION 'A client/service role has direct access to private receipt rows.';
  END IF;
  IF has_sequence_privilege('anon', 'private.valex_wallet_payment_receipt_seq', 'USAGE')
     OR has_sequence_privilege('authenticated', 'private.valex_wallet_payment_receipt_seq', 'USAGE')
     OR has_sequence_privilege('service_role', 'private.valex_wallet_payment_receipt_seq', 'USAGE') THEN
    RAISE EXCEPTION 'A client/service role has direct access to the private receipt sequence.';
  END IF;
  IF has_function_privilege('anon', 'public.wallet_payment_receipt_get(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.wallet_payment_receipt_get(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.wallet_checkout(jsonb,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.wallet_checkout(jsonb,uuid,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.wallet_checkout(jsonb,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Receipt/checkout RPC execution grants do not match the intended roles.';
  END IF;
  IF has_function_privilege('authenticated', 'private.wallet_release_hold(uuid,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.wallet_refund_order(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Internal release/refund functions are directly executable by authenticated users.';
  END IF;
END;
$privileges$;

DO $ledger$
DECLARE
  v_buyer constant uuid := '00000000-0000-0000-0000-000000000001';
  v_seller constant uuid := '00000000-0000-0000-0000-000000000002';
  v_shop constant uuid := '00000000-0000-0000-0000-000000000011';
  v_release_order constant uuid := '00000000-0000-0000-0000-000000000081';
  v_partial_order_one constant uuid := '00000000-0000-0000-0000-000000000082';
  v_partial_order_two constant uuid := '00000000-0000-0000-0000-000000000083';
  v_release_receipt uuid;
  v_group_receipt uuid;
  v_ledger_id uuid;
  v_buyer_balance bigint;
  v_seller_available bigint;
  v_seller_blocked bigint;
  v_platform_available bigint;
  v_platform_blocked bigint;
  v_api_result jsonb;
BEGIN
  INSERT INTO public.orders(
    id, buyer_id, shop_id, number, status, payment_status, fulfillment_state,
    seller_decision, paid_at, accept_by, subtotal_cents, shipping_cents,
    total_cents, delivery_mode, delivered_by, commission_cents, paid_from_wallet
  )
  VALUES (
    v_release_order, v_buyer, v_shop, 'VX-CI-RELEASE',
    'confirmed', 'received', 'paid', 'pending',
    now(), now() + interval '24 hours', 10000, 0,
    10000, 'delivery', 'valex', 2000, true
  );

  INSERT INTO private.wallet_payment_receipts(
    buyer_id, idempotency_key, cart_hash, total_cents,
    balance_before_cents, balance_after_cents, details
  )
  VALUES (
    v_buyer, 'ci-release-receipt-key-0001', 'ci-release-cart',
    10000, 50000, 40000,
    jsonb_build_object('buyer', jsonb_build_object('name', 'Acheteur Test'),
      'summary', jsonb_build_object('total_cents', 10000), 'orders', '[]'::jsonb)
  )
  RETURNING id INTO v_release_receipt;

  v_ledger_id := private.wallet_order_pay_receipt(
    v_buyer, v_seller, v_release_order, 10000, 8000, 2000, 'VX-CI-RELEASE'
  );

  INSERT INTO public.wallet_holds(
    order_id, user_id, amount_cents, status, buyer_paid_cents,
    platform_fee_cents, receipt_id, ledger_transaction_id
  )
  VALUES (
    v_release_order, v_seller, 8000, 'held', 10000,
    2000, v_release_receipt, v_ledger_id
  );

  IF NOT private.wallet_release_hold(v_release_order, 'Réception confirmée en test CI') THEN
    RAISE EXCEPTION 'Seller/platform hold release unexpectedly returned false.';
  END IF;
  IF private.wallet_release_hold(v_release_order, 'Double libération CI') THEN
    RAISE EXCEPTION 'A second release should not move funds again.';
  END IF;

  SELECT available_cents INTO v_buyer_balance FROM public.wallet_accounts WHERE user_id = v_buyer;
  SELECT available_cents, blocked_cents INTO v_seller_available, v_seller_blocked
  FROM public.wallet_accounts WHERE user_id = v_seller;
  SELECT available_cents, blocked_cents INTO v_platform_available, v_platform_blocked
  FROM public.wallet_accounts WHERE account_code = 'valex_revenue';

  IF v_buyer_balance <> 40000
     OR v_seller_available <> 8000 OR v_seller_blocked <> 0
     OR v_platform_available <> 2000 OR v_platform_blocked <> 0 THEN
    RAISE EXCEPTION 'Release accounting is incorrect: buyer %, seller %/% , platform %/%',
      v_buyer_balance, v_seller_available, v_seller_blocked,
      v_platform_available, v_platform_blocked;
  END IF;

  INSERT INTO public.orders(
    id, buyer_id, shop_id, number, status, payment_status, fulfillment_state,
    seller_decision, paid_at, accept_by, subtotal_cents, shipping_cents,
    total_cents, delivery_mode, delivered_by, commission_cents, paid_from_wallet
  )
  VALUES
    (v_partial_order_one, v_buyer, v_shop, 'VX-CI-PARTIAL-1',
     'confirmed', 'received', 'paid', 'pending', now(), now()+interval '24 hours',
     10000, 0, 10000, 'delivery', 'valex', 2000, true),
    (v_partial_order_two, v_buyer, v_shop, 'VX-CI-PARTIAL-2',
     'confirmed', 'received', 'paid', 'pending', now(), now()+interval '24 hours',
     10000, 0, 10000, 'delivery', 'valex', 2000, true);

  INSERT INTO private.wallet_payment_receipts(
    buyer_id, idempotency_key, cart_hash, total_cents,
    balance_before_cents, balance_after_cents, details
  )
  VALUES (
    v_buyer, 'ci-partial-receipt-key-0001', 'ci-partial-cart',
    20000, 40000, 20000,
    jsonb_build_object('buyer', jsonb_build_object('name', 'Acheteur Test'),
      'summary', jsonb_build_object('total_cents', 20000), 'orders', '[]'::jsonb)
  )
  RETURNING id INTO v_group_receipt;

  v_ledger_id := private.wallet_order_pay_receipt(
    v_buyer, v_seller, v_partial_order_one, 10000, 8000, 2000, 'VX-CI-PARTIAL-1'
  );
  INSERT INTO public.wallet_holds(
    order_id, user_id, amount_cents, status, buyer_paid_cents,
    platform_fee_cents, receipt_id, ledger_transaction_id
  )
  VALUES (v_partial_order_one, v_seller, 8000, 'held', 10000, 2000, v_group_receipt, v_ledger_id);

  v_ledger_id := private.wallet_order_pay_receipt(
    v_buyer, v_seller, v_partial_order_two, 10000, 8000, 2000, 'VX-CI-PARTIAL-2'
  );
  INSERT INTO public.wallet_holds(
    order_id, user_id, amount_cents, status, buyer_paid_cents,
    platform_fee_cents, receipt_id, ledger_transaction_id
  )
  VALUES (v_partial_order_two, v_seller, 8000, 'held', 10000, 2000, v_group_receipt, v_ledger_id);

  IF NOT private.wallet_refund_order(v_partial_order_one, 'Remboursement partiel du panier CI') THEN
    RAISE EXCEPTION 'First order refund unexpectedly returned false.';
  END IF;
  IF (SELECT status FROM private.wallet_payment_receipts WHERE id = v_group_receipt) <> 'partially_refunded' THEN
    RAISE EXCEPTION 'Receipt must become partially_refunded after the first order refund.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, false);
  v_api_result := public.wallet_payment_receipt_get(v_group_receipt);
  IF v_api_result->>'status' <> 'partially_refunded'
     OR (v_api_result->>'refunded_cents')::bigint <> 10000 THEN
    RAISE EXCEPTION 'Receipt getter did not expose the correct partial refund status: %', v_api_result;
  END IF;

  IF NOT private.wallet_refund_order(v_partial_order_two, 'Remboursement du reste du panier CI') THEN
    RAISE EXCEPTION 'Second order refund unexpectedly returned false.';
  END IF;
  IF NOT private.wallet_refund_order(v_partial_order_two, 'Remboursement idempotent CI') THEN
    RAISE EXCEPTION 'Repeated refund should be idempotent.';
  END IF;

  v_api_result := public.wallet_payment_receipt_get(v_group_receipt);
  IF v_api_result->>'status' <> 'refunded'
     OR (v_api_result->>'refunded_cents')::bigint <> 20000 THEN
    RAISE EXCEPTION 'Receipt getter did not expose the final refund state: %', v_api_result;
  END IF;

  SELECT available_cents INTO v_buyer_balance FROM public.wallet_accounts WHERE user_id = v_buyer;
  SELECT available_cents, blocked_cents INTO v_seller_available, v_seller_blocked
  FROM public.wallet_accounts WHERE user_id = v_seller;
  SELECT available_cents, blocked_cents INTO v_platform_available, v_platform_blocked
  FROM public.wallet_accounts WHERE account_code = 'valex_revenue';

  IF v_buyer_balance <> 40000
     OR v_seller_available <> 8000 OR v_seller_blocked <> 0
     OR v_platform_available <> 2000 OR v_platform_blocked <> 0 THEN
    RAISE EXCEPTION 'Refund accounting is incorrect: buyer %, seller %/% , platform %/%',
      v_buyer_balance, v_seller_available, v_seller_blocked,
      v_platform_available, v_platform_blocked;
  END IF;
END;
$ledger$;

-- A different authenticated identity must not be able to read the receipt.
DO $ownership$
DECLARE
  v_receipt_id uuid;
  v_message text;
BEGIN
  SELECT id INTO v_receipt_id
  FROM private.wallet_payment_receipts
  WHERE idempotency_key = 'ci-partial-receipt-key-0001';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  BEGIN
    PERFORM public.wallet_payment_receipt_get(v_receipt_id);
    RAISE EXCEPTION 'A non-owner was allowed to read a buyer receipt.';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'Reçu introuvable.' THEN
      RAISE;
    END IF;
  END;
END;
$ownership$;

SELECT 'wallet payment receipt migration smoke tests passed' AS result;
