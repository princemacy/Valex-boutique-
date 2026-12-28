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
     OR v_seller_available <> 11500 OR v_seller_blocked <> 0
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
     OR v_seller_available <> 11500 OR v_seller_blocked <> 0
     OR v_platform_available <> 2000 OR v_platform_blocked <> 0 THEN
    RAISE EXCEPTION 'Refund accounting is incorrect: buyer %, seller %/% , platform %/%',
      v_buyer_balance, v_seller_available, v_seller_blocked,
      v_platform_available, v_platform_blocked;
  END IF;
END;
$ledger$;

-- Exercise the actual new wallet_checkout RPC with two synthetic shops.
-- The surrounding transaction is rolled back after deferred ledger checks run.
BEGIN;
DO $checkout$
DECLARE
  v_buyer constant uuid := '00000000-0000-0000-0000-000000000001';
  v_shop_valex constant uuid := '00000000-0000-0000-0000-000000000011';
  v_shop_seller constant uuid := '00000000-0000-0000-0000-000000000012';
  v_key constant text := 'ci-wallet-checkout-key-0001';
  v_payload jsonb := jsonb_build_array(
    jsonb_build_object(
      'shop_id', '00000000-0000-0000-0000-000000000011',
      'items', jsonb_build_array(jsonb_build_object('variant_id', 'variant-valex-1', 'qty', 1))
    ),
    jsonb_build_object(
      'shop_id', '00000000-0000-0000-0000-000000000012',
      'items', jsonb_build_array(jsonb_build_object('variant_id', 'variant-seller-1', 'qty', 1))
    )
  );
  v_mismatched_payload jsonb;
  v_result jsonb;
  v_reused jsonb;
  v_receipt_id uuid;
  v_api jsonb;
  v_details jsonb;
  v_first_order jsonb;
  v_second_order jsonb;
  v_balance bigint;
  v_seller_one_blocked bigint;
  v_seller_two_blocked bigint;
  v_platform_blocked bigint;
  v_failed boolean := false;
  v_message text;
  v_order_count integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);

  v_result := public.wallet_checkout(v_payload, NULL, v_key);
  IF COALESCE((v_result->>'ok')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Wallet checkout did not return ok=true: %', v_result;
  END IF;
  IF (v_result->>'total_cents')::bigint <> 24000
     OR (v_result->>'balance_cents')::bigint <> 16000
     OR v_result->>'receipt_number' NOT LIKE 'VX-REC-%'
     OR COALESCE((v_result->>'reused')::boolean, true) THEN
    RAISE EXCEPTION 'Wallet checkout returned incorrect totals/reference: %', v_result;
  END IF;

  v_receipt_id := (v_result->>'receipt_id')::uuid;
  SELECT details INTO v_details
  FROM private.wallet_payment_receipts
  WHERE id = v_receipt_id AND buyer_id = v_buyer;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The multi-shop wallet checkout did not persist its receipt.';
  END IF;

  IF jsonb_array_length(v_details->'orders') <> 2
     OR (v_details->'summary'->>'subtotal_cents')::bigint <> 20000
     OR (v_details->'summary'->>'shipping_cents')::bigint <> 4000
     OR (v_details->'summary'->>'total_cents')::bigint <> 24000
     OR (v_details->'summary'->>'seller_blocked_cents')::bigint <> 21000
     OR (v_details->'summary'->>'platform_fee_cents')::bigint <> 3000 THEN
    RAISE EXCEPTION 'The receipt totals or distribution are incorrect: %', v_details->'summary';
  END IF;

  SELECT e.value INTO v_first_order
  FROM jsonb_array_elements(v_details->'orders') AS e(value)
  WHERE e.value->>'shop_id' = v_shop_valex::text;
  SELECT e.value INTO v_second_order
  FROM jsonb_array_elements(v_details->'orders') AS e(value)
  WHERE e.value->>'shop_id' = v_shop_seller::text;
  IF (v_first_order->>'seller_blocked_cents')::bigint <> 9000
     OR (v_first_order->>'platform_fee_cents')::bigint <> 3000
     OR (v_second_order->>'seller_blocked_cents')::bigint <> 12000
     OR (v_second_order->>'platform_fee_cents')::bigint <> 0 THEN
    RAISE EXCEPTION 'Seller/VAlex split per shop is incorrect: %', v_details->'orders';
  END IF;

  IF (v_first_order->>'accept_by')::timestamptz IS NULL
     OR (v_first_order->>'accept_by')::timestamptz
        <> (v_first_order->>'paid_at')::timestamptz + interval '24 hours'
     OR v_first_order->>'seller_decision' <> 'pending'
     OR (v_second_order->>'accept_by')::timestamptz IS NULL
     OR (v_second_order->>'accept_by')::timestamptz
        <> (v_second_order->>'paid_at')::timestamptz + interval '24 hours' THEN
    RAISE EXCEPTION 'Exact paid_at/accept_by acceptance window was not preserved.';
  END IF;

  IF (v_result->'orders'->0->>'receipt_id')::uuid <> v_receipt_id
     OR v_result->'orders'->1->>'receipt_number' <> v_result->>'receipt_number'
     OR NOT EXISTS (
       SELECT 1 FROM public.orders o
       WHERE o.wallet_receipt_id = v_receipt_id
         AND o.payment_ref = 'VAlex ' || (v_result->>'receipt_number')
         AND o.paid_from_wallet
         AND o.payment_status = 'received'
     ) THEN
    RAISE EXCEPTION 'The generated orders are not linked to the same payment receipt.';
  END IF;

  IF (SELECT COUNT(*) FROM public.wallet_holds WHERE receipt_id = v_receipt_id) <> 2
     OR NOT EXISTS (
       SELECT 1 FROM public.wallet_holds
       WHERE receipt_id = v_receipt_id
         AND user_id = '00000000-0000-0000-0000-000000000002'
         AND amount_cents = 9000 AND buyer_paid_cents = 12000
         AND platform_fee_cents = 3000 AND status = 'held'
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.wallet_holds
       WHERE receipt_id = v_receipt_id
         AND user_id = '00000000-0000-0000-0000-000000000003'
         AND amount_cents = 12000 AND buyer_paid_cents = 12000
         AND platform_fee_cents = 0 AND status = 'held'
     ) THEN
    RAISE EXCEPTION 'Wallet holds do not match the multi-shop receipt.';
  END IF;

  SELECT available_cents INTO v_balance
  FROM public.wallet_accounts WHERE user_id = v_buyer;
  SELECT blocked_cents INTO v_seller_one_blocked
  FROM public.wallet_accounts WHERE user_id = '00000000-0000-0000-0000-000000000002';
  SELECT blocked_cents INTO v_seller_two_blocked
  FROM public.wallet_accounts WHERE user_id = '00000000-0000-0000-0000-000000000003';
  SELECT blocked_cents INTO v_platform_blocked
  FROM public.wallet_accounts WHERE account_code = 'valex_revenue';
  IF v_balance <> 16000 OR v_seller_one_blocked <> 9000
     OR v_seller_two_blocked <> 12000 OR v_platform_blocked <> 3000 THEN
    RAISE EXCEPTION 'Wallet balances do not reconcile with checkout ledger.';
  END IF;

  IF (SELECT array_length(ledger_transaction_ids, 1)
      FROM private.wallet_payment_receipts WHERE id = v_receipt_id) <> 2 THEN
    RAISE EXCEPTION 'Receipt does not retain both checkout ledger transaction IDs.';
  END IF;

  v_api := public.wallet_payment_receipt_get(v_receipt_id);
  IF v_api->>'status' <> 'paid'
     OR (v_api->>'total_cents')::bigint <> 24000
     OR v_api->>'receipt_number' <> v_result->>'receipt_number' THEN
    RAISE EXCEPTION 'Buyer receipt RPC did not return the checkout receipt: %', v_api;
  END IF;

  -- Retrying the exact same checkout must reuse the same receipt and debit once.
  v_reused := public.wallet_checkout(v_payload, NULL, v_key);
  IF COALESCE((v_reused->>'reused')::boolean, false) IS NOT TRUE
     OR (v_reused->>'receipt_id')::uuid <> v_receipt_id
     OR (SELECT available_cents FROM public.wallet_accounts WHERE user_id = v_buyer) <> 16000 THEN
    RAISE EXCEPTION 'Idempotent retry created a second debit or receipt: %', v_reused;
  END IF;
  SELECT COUNT(*) INTO v_order_count
  FROM public.wallet_checkouts WHERE buyer_id = v_buyer AND idempotency_key = v_key;
  IF v_order_count <> 1 THEN
    RAISE EXCEPTION 'Idempotency created duplicate wallet_checkout records.';
  END IF;

  v_mismatched_payload := jsonb_build_array(v_payload->0);
  BEGIN
    PERFORM public.wallet_checkout(v_mismatched_payload, NULL, v_key);
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message = 'Cette clé a déjà été utilisée pour un autre panier.' THEN
      v_failed := true;
    ELSE
      RAISE;
    END IF;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'Reusing one idempotency key for a different cart was not rejected.';
  END IF;
END;
$checkout$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;

-- NatCash checkout: grouped external payment, one receipt, fee split and guarded seller release.
BEGIN;
DO $natcash$
DECLARE
  v_buyer constant uuid := '00000000-0000-0000-0000-000000000001';
  v_shop_valex constant uuid := '00000000-0000-0000-0000-000000000011';
  v_shop_seller constant uuid := '00000000-0000-0000-0000-000000000012';
  v_order_one constant uuid := '00000000-0000-0000-0000-000000000091';
  v_order_two constant uuid := '00000000-0000-0000-0000-000000000092';
  v_group constant uuid := '00000000-0000-0000-0000-000000000093';
  v_receipt uuid;
  v_result text;
  v_api jsonb;
  v_summary jsonb;
  v_first jsonb;
  v_second jsonb;
  v_balance bigint;
  v_seller_one bigint;
  v_seller_two bigint;
  v_valex bigint;
  v_provider_fee bigint;
  v_definition text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);

  v_definition := pg_get_functiondef('public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'::regprocedure);
  IF position('p_provider=''kobara'' and p_method<>''moncash''' IN v_definition) > 0 THEN
    RAISE EXCEPTION 'Kobara NatCash is still blocked by the order checkout guard.';
  END IF;
  BEGIN
    PERFORM public.checkout_place_order_group_v2(
      jsonb_build_array(jsonb_build_object('shop_id',v_shop_valex,'items',jsonb_build_array())),
      NULL,'natcash','ci-natcash-guard-key-0001','kobara'
    );
    RAISE EXCEPTION 'NatCash order payload unexpectedly passed an empty-items validation.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'La liste des articles d’une boutique est invalide.' THEN
      RAISE;
    END IF;
  END;

  INSERT INTO public.orders(
    id,buyer_id,shop_id,number,status,payment_method,payment_status,
    fulfillment_state,subtotal_cents,discount_cents,shipping_cents,
    delivery_fee_cents,total_cents,delivery_mode,delivered_by,
    commission_cents,paid_from_wallet
  )
  VALUES
    (v_order_one,v_buyer,v_shop_valex,'VX-CI-NATCASH-1','pending','online','unpaid',
     'pending_payment',10000,0,0,0,10000,'delivery','valex',2500,false),
    (v_order_two,v_buyer,v_shop_seller,'VX-CI-NATCASH-2','pending','online','unpaid',
     'pending_payment',10000,0,0,0,10000,'delivery','seller',0,false);

  INSERT INTO public.order_items(order_id,title,variant_label,qty,unit_price_cents,line_total_cents)
  VALUES
    (v_order_one,'Article NatCash VAlex','Standard',1,10000,10000),
    (v_order_two,'Article NatCash vendeur','Standard',1,10000,10000);

  INSERT INTO public.checkout_groups(
    id,buyer_id,provider,method,currency,amount_cents,status,
    idempotency_key,environment,metadata
  )
  VALUES(
    v_group,v_buyer,'kobara','natcash','HTG',20000,'created',
    'ci-natcash-group-key-0001','live',
    jsonb_build_object('refund_destination_method','natcash','refund_destination_phone','50930000001')
  );
  INSERT INTO public.checkout_group_orders(checkout_group_id,order_id,amount_cents)
  VALUES(v_group,v_order_one,10000),(v_group,v_order_two,10000);

  v_result:=public.checkout_group_settle_with_receipt(
    v_group,'live','ci-natcash-event-0001','payment.succeeded',
    'ci-natcash-payment-0001','CI-NATCASH-REFERENCE','natcash','HTG',
    20000,400,19600
  );
  IF v_result<>'paid' THEN
    RAISE EXCEPTION 'NatCash group settlement did not return paid: %',v_result;
  END IF;

  SELECT receipt_id INTO v_receipt FROM public.checkout_groups WHERE id=v_group;
  IF v_receipt IS NULL THEN RAISE EXCEPTION 'NatCash group did not receive one payment receipt.'; END IF;
  IF (SELECT COUNT(*) FROM public.orders WHERE wallet_receipt_id=v_receipt)<>2
     OR (SELECT COUNT(*) FROM public.wallet_holds WHERE receipt_id=v_receipt)<>2 THEN
    RAISE EXCEPTION 'NatCash receipt was not linked to every order and seller hold.';
  END IF;

  SELECT details->'summary' INTO v_summary FROM private.wallet_payment_receipts WHERE id=v_receipt;
  IF (SELECT payment_method FROM private.wallet_payment_receipts WHERE id=v_receipt)<>'natcash'
     OR (v_summary->>'total_cents')::bigint<>20000
     OR (v_summary->>'seller_blocked_cents')::bigint<>17100
     OR (v_summary->>'platform_fee_cents')::bigint<>2500
     OR (v_summary->>'provider_fee_cents')::bigint<>400 THEN
    RAISE EXCEPTION 'NatCash receipt totals or fee split are incorrect: %',v_summary;
  END IF;

  SELECT e.value INTO v_first
  FROM jsonb_array_elements((SELECT details->'orders' FROM private.wallet_payment_receipts WHERE id=v_receipt)) e(value)
  WHERE e.value->>'order_id'=v_order_one::text;
  SELECT e.value INTO v_second
  FROM jsonb_array_elements((SELECT details->'orders' FROM private.wallet_payment_receipts WHERE id=v_receipt)) e(value)
  WHERE e.value->>'order_id'=v_order_two::text;
  IF (v_first->>'seller_blocked_cents')::bigint<>7300
     OR (v_first->>'platform_fee_cents')::bigint<>2500
     OR (v_first->>'provider_fee_cents')::bigint<>200
     OR (v_second->>'seller_blocked_cents')::bigint<>9800
     OR (v_second->>'platform_fee_cents')::bigint<>0
     OR (v_second->>'provider_fee_cents')::bigint<>200 THEN
    RAISE EXCEPTION 'NatCash per-order allocation is incorrect: %, %',v_first,v_second;
  END IF;

  -- Disputes prevent automatic release. The other hold releases only on delivered.
  INSERT INTO public.disputes(order_id,status) VALUES(v_order_two,'open');
  UPDATE public.orders SET status='delivered',fulfillment_state='confirmed_received' WHERE id=v_order_one;
  IF (SELECT status FROM public.wallet_holds WHERE order_id=v_order_one)<>'released'
     OR (SELECT status FROM public.wallet_holds WHERE order_id=v_order_two)<>'held' THEN
    RAISE EXCEPTION 'NatCash seller holds did not respect delivery/dispute guards.';
  END IF;
  UPDATE public.disputes SET status='resolved' WHERE order_id=v_order_two;
  UPDATE public.orders SET status='shipped' WHERE id=v_order_two;
  UPDATE public.orders SET status='delivered',fulfillment_state='confirmed_received' WHERE id=v_order_two;
  IF (SELECT COUNT(*) FROM public.wallet_holds WHERE receipt_id=v_receipt AND status='released')<>2 THEN
    RAISE EXCEPTION 'NatCash holds did not release after confirmed delivery.';
  END IF;

  SELECT available_cents INTO v_seller_one FROM public.wallet_accounts WHERE user_id='00000000-0000-0000-0000-000000000002';
  SELECT available_cents INTO v_seller_two FROM public.wallet_accounts WHERE user_id='00000000-0000-0000-0000-000000000003';
  SELECT available_cents INTO v_valex FROM public.wallet_accounts WHERE account_code='valex_revenue';
  SELECT available_cents INTO v_provider_fee FROM public.wallet_accounts WHERE account_code='kobara_processing_fee';
  IF v_seller_one<>18800 OR v_seller_two<>9800 OR v_valex<>4500 OR v_provider_fee<>400 THEN
    RAISE EXCEPTION 'NatCash post-release balances are incorrect: sellers %, %, VAlex %, provider %',
      v_seller_one,v_seller_two,v_valex,v_provider_fee;
  END IF;

  v_api:=public.wallet_payment_receipt_get(v_receipt);
  IF v_api->>'status'<>'paid'
     OR (v_api->>'refunded_cents')::bigint<>0
     OR v_api->>'provider_currency'<>'HTG'
     OR (v_api->>'provider_amount_minor')::bigint<>20000 THEN
    RAISE EXCEPTION 'NatCash receipt getter returned incorrect settlement metadata: %',v_api;
  END IF;
END;
$natcash$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;

-- Mastercard top-up: HTG quote locked, USD settlement converted, net wallet credit and receipt.
BEGIN;
DO $card_topup$
DECLARE
  v_buyer constant uuid := '00000000-0000-0000-0000-000000000001';
  v_topup constant uuid := '00000000-0000-0000-0000-000000000101';
  v_bad_topup constant uuid := '00000000-0000-0000-0000-000000000102';
  v_result text;
  v_receipt uuid;
  v_api jsonb;
  v_balance bigint;
  v_failed boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',v_buyer::text,true);
  SELECT available_cents INTO v_balance FROM public.wallet_accounts WHERE user_id=v_buyer;
  IF v_balance<>40000 THEN RAISE EXCEPTION 'Unexpected starting buyer balance for card top-up test: %',v_balance; END IF;

  INSERT INTO public.buyer_wallet_topups(
    id,user_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,
    environment,method,status,provider,provider_payment_id,idempotency_key
  )
  VALUES
    (v_topup,v_buyer,20000,600,20000,19400,'live','card','pending','kobara','ci-card-payment-0001','ci-card-topup-key-0001'),
    (v_bad_topup,v_buyer,20000,600,20000,19400,'live','card','pending','kobara','ci-card-payment-0002','ci-card-topup-key-0002');

  v_result:=public.buyer_wallet_topup_settle_card(
    v_topup,'live','ci-card-event-0001','payment.succeeded',
    'ci-card-payment-0001','CI-CARD-REFERENCE','USD',
    150,5,145,20000,133.333333
  );
  IF v_result<>'paid' THEN RAISE EXCEPTION 'Card top-up did not settle paid: %',v_result; END IF;

  SELECT receipt_id INTO v_receipt FROM public.buyer_wallet_topups WHERE id=v_topup;
  IF v_receipt IS NULL THEN RAISE EXCEPTION 'Card top-up receipt was not created.'; END IF;

  SELECT available_cents INTO v_balance FROM public.wallet_accounts WHERE user_id=v_buyer;
  IF v_balance<>59400 THEN RAISE EXCEPTION 'Card top-up credited an incorrect net amount: %',v_balance; END IF;

  v_api:=public.wallet_payment_receipt_get(v_receipt);
  IF v_api->>'payment_method'<>'card'
     OR v_api->>'provider_currency'<>'USD'
     OR (v_api->>'provider_amount_minor')::bigint<>150
     OR (v_api->>'provider_fee_minor')::bigint<>5
     OR (v_api->>'provider_net_minor')::bigint<>145
     OR abs((v_api->>'exchange_rate_htg_per_usd')::numeric-133.333333)>0.000001
     OR (v_api->>'balance_before_cents')::bigint<>40000
     OR (v_api->>'balance_after_cents')::bigint<>59400
     OR (v_api->'details'->'summary'->>'valex_fee_cents')::bigint<>600
     OR (v_api->'details'->'summary'->>'net_amount_cents')::bigint<>19400 THEN
    RAISE EXCEPTION 'Card receipt is missing the original quote, FX, provider fees or net wallet credit: %',v_api;
  END IF;

  BEGIN
    PERFORM public.buyer_wallet_topup_settle_card(
      v_bad_topup,'live','ci-card-event-invalid','payment.succeeded',
      'ci-card-payment-0002','CI-CARD-INVALID','USD',
      150,5,145,19999,133.333333
    );
  EXCEPTION WHEN raise_exception THEN
    v_failed:=true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Card settlement accepted a mismatched original HTG quote.'; END IF;
  IF (SELECT status FROM public.buyer_wallet_topups WHERE id=v_bad_topup)<>'pending' THEN
    RAISE EXCEPTION 'Invalid card settlement changed the top-up status.';
  END IF;
  SELECT available_cents INTO v_balance FROM public.wallet_accounts WHERE user_id=v_buyer;
  IF v_balance<>59400 THEN RAISE EXCEPTION 'Invalid card settlement modified the buyer wallet.'; END IF;

  -- A duplicate webhook must not credit the same card top-up twice.
  v_result:=public.buyer_wallet_topup_settle_card(
    v_topup,'live','ci-card-event-duplicate','payment.succeeded',
    'ci-card-payment-0001','CI-CARD-REFERENCE','USD',
    150,5,145,20000,133.333333
  );
  IF v_result<>'duplicate_paid' THEN RAISE EXCEPTION 'Duplicate card webhook was not idempotent: %',v_result; END IF;
  SELECT available_cents INTO v_balance FROM public.wallet_accounts WHERE user_id=v_buyer;
  IF v_balance<>59400 THEN RAISE EXCEPTION 'Duplicate card webhook credited the wallet twice.'; END IF;
END;
$card_topup$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;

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


DO $natcash_card_paths$
DECLARE
  v_create text;
  v_place text;
  v_receipt text;
  v_topup text;
  v_card_setting text;
BEGIN
  SELECT pg_get_functiondef('public.checkout_group_create_v2(uuid[],text,text,text)'::regprocedure)
    INTO v_create;
  SELECT pg_get_functiondef('public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'::regprocedure)
    INTO v_place;

  IF position('p_provider=''kobara'' and p_method<>''moncash''' IN v_create) > 0
     OR position('p_provider=''kobara'' and p_method<>''moncash''' IN v_place) > 0 THEN
    RAISE EXCEPTION 'NatCash is still blocked for Kobara in a checkout creation function.';
  END IF;

  IF position('p_method not in (''moncash'',''natcash'')' IN v_create) = 0
     OR position('p_method not in (''moncash'',''natcash'')' IN v_place) = 0
     OR position('p_provider=''kobara'' and p_method<>''moncash''' IN v_create) > 0
     OR position('p_provider=''kobara'' and p_method<>''moncash''' IN v_place) > 0
     OR position('p_provider=''tranzak'' and p_method<>''moncash''' IN v_create) = 0
     OR position('p_provider=''tranzak'' and p_method<>''moncash''' IN v_place) = 0 THEN
    RAISE EXCEPTION 'Checkout methods must allow Kobara NatCash while preserving Tranzak MonCash only.';
  END IF;

  IF NOT has_function_privilege('authenticated',
       'public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'::regprocedure,'EXECUTE')
     OR has_function_privilege('anon',
       'public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'::regprocedure,'EXECUTE')
     OR NOT has_function_privilege('service_role',
       'public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)'::regprocedure,'EXECUTE') THEN
    RAISE EXCEPTION 'Order checkout RPC must be executable by authenticated buyers and service_role, but not anon.';
  END IF;

  IF to_regprocedure('public.checkout_group_settle_with_receipt(uuid,text,text,text,text,text,text,text,bigint,bigint,bigint)') IS NULL
     OR to_regprocedure('public.wallet_payment_receipt_group_get(uuid)') IS NULL
     OR to_regprocedure('public.buyer_wallet_topup_settle_card(uuid,text,text,text,text,text,text,bigint,bigint,bigint,bigint,numeric)') IS NULL THEN
    RAISE EXCEPTION 'NatCash or card receipt settlement functions are missing.';
  END IF;

  SELECT pg_get_functiondef('public.wallet_payment_receipt_get(uuid)'::regprocedure)
    INTO v_receipt;
  SELECT pg_get_functiondef('public.buyer_wallet_topup_settle_card(uuid,text,text,text,text,text,text,bigint,bigint,bigint,bigint,numeric)'::regprocedure)
    INTO v_topup;

  IF position('auth.uid()' IN v_receipt) = 0
     OR position('buyer_id' IN v_receipt) = 0
     OR position('p_original_quote_cents' IN v_topup) = 0
     OR position('charge_amount_cents' IN v_topup) = 0
     OR position('p_exchange_rate_htg_per_usd' IN v_topup) = 0
     OR position('p_fee_minor' IN v_topup) = 0
     OR position('p_net_minor' IN v_topup) = 0 THEN
    RAISE EXCEPTION 'Receipt ownership or card settlement quote checks are missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.buyer_wallet_topups'::regclass
      AND conname='buyer_wallet_topups_method_check'
      AND pg_get_constraintdef(oid) LIKE '%card%'
  ) THEN
    RAISE EXCEPTION 'The card top-up method is not allowed by the table constraint.';
  END IF;

  SELECT value INTO v_card_setting
  FROM public.app_settings
  WHERE key='kobara_card_enabled';
  IF COALESCE(v_card_setting,'off') <> 'off' THEN
    RAISE EXCEPTION 'Kobara card top-ups must remain disabled until merchant activation.';
  END IF;
END;
$natcash_card_paths$;
