DO $$
DECLARE
  seller uuid := '11111111-1111-4111-8111-111111111111';
  seller_pending uuid := '22222222-2222-4222-8222-222222222222';
  blocked_seller uuid := '33333333-3333-4333-8333-333333333333';
  influencer uuid := '44444444-4444-4444-8444-444444444444';
  seller_mixed uuid := '55555555-5555-4555-8555-555555555555';
  mixed_withdrawal uuid;
  order_delivery uuid;
  order_transit uuid;
  order_cash_paid uuid;
  order_cash_unpaid uuid;
  v_due timestamptz;
  n integer;
  approved_count integer;
BEGIN
  INSERT INTO public.profiles(id,is_blocked) VALUES
    (seller,false),(seller_pending,false),(blocked_seller,true),(influencer,false),(seller_mixed,false);
  INSERT INTO public.shops(owner_id,status,is_active) VALUES
    (seller,'approved',true),(seller_pending,'pending',true),(blocked_seller,'approved',true),(seller_mixed,'approved',true);

  -- Deadline is stamped once when seller accepts, not at payment or shipment.
  INSERT INTO public.orders(status,payment_method,payment_status,fulfillment_state,delivery_mode,seller_decision)
  VALUES('confirmed','online','paid','paid','delivery','pending')
  RETURNING id INTO order_delivery;
  UPDATE public.orders SET fulfillment_state='accepted_by_seller' WHERE id=order_delivery;
  SELECT due_by INTO v_due FROM public.orders WHERE id=order_delivery;
  IF v_due < now()+interval '71 hours 59 minutes'
     OR v_due > now()+interval '72 hours 1 minute' THEN
    RAISE EXCEPTION 'Seller acceptance must start a 72 hour deadline, got %',v_due;
  END IF;

  -- An overdue online order is cancelled, restocked, and queued for Kobara refund.
  UPDATE public.orders
  SET fulfillment_state='preparing',status='confirmed',due_by=now()-interval '1 minute'
  WHERE id=order_delivery;
  n := public.expire_pending_orders();
  IF n <> 1 THEN RAISE EXCEPTION 'Expected one overdue order to expire, got %',n; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_delivery AND fulfillment_state='refund_pending'
      AND status='cancelled' AND refund_due=true AND seller_decision='expired'
  ) THEN RAISE EXCEPTION 'Overdue online order must enter refund_pending.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.test_refund_queue WHERE order_id=order_delivery) THEN
    RAISE EXCEPTION 'Overdue online order must queue Kobara refund.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.test_restocked_orders WHERE order_id=order_delivery) THEN
    RAISE EXCEPTION 'Overdue unshipped order must restock inventory.';
  END IF;

  -- A parcel already in transit is flagged for review, never auto-refunded or restocked.
  INSERT INTO public.orders(status,payment_method,payment_status,fulfillment_state,delivery_mode,seller_decision,due_by)
  VALUES('shipped','online','paid','in_transit','delivery','accepted',now()-interval '1 minute')
  RETURNING id INTO order_transit;
  PERFORM public.expire_pending_orders();
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_transit AND fulfillment_state='refund_pending'
      AND status='cancelled' AND refund_due=true
  ) THEN RAISE EXCEPTION 'Overdue in-transit order must be flagged for refund review.'; END IF;
  IF EXISTS (SELECT 1 FROM public.test_refund_queue WHERE order_id=order_transit) THEN
    RAISE EXCEPTION 'An in-transit parcel must not be automatically refunded before tracking review.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.test_restocked_orders WHERE order_id=order_transit) THEN
    RAISE EXCEPTION 'An in-transit parcel must not be restocked before return.';
  END IF;

  -- Paid cash orders require a manual refund; no Kobara request is fabricated.
  INSERT INTO public.orders(status,payment_method,payment_status,fulfillment_state,delivery_mode,seller_decision,due_by)
  VALUES('confirmed','cash','received','preparing','delivery','accepted',now()-interval '1 minute')
  RETURNING id INTO order_cash_paid;
  PERFORM public.expire_pending_orders();
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_cash_paid AND fulfillment_state='refund_pending' AND refund_due=true
  ) THEN RAISE EXCEPTION 'Paid cash order must be marked for manual refund.'; END IF;
  IF EXISTS (SELECT 1 FROM public.test_refund_queue WHERE order_id=order_cash_paid) THEN
    RAISE EXCEPTION 'Cash refund must not be sent to Kobara automatically.';
  END IF;

  -- Unpaid cash order expires without creating a refund.
  INSERT INTO public.orders(status,payment_method,payment_status,fulfillment_state,delivery_mode,seller_decision,accept_by)
  VALUES('pending','cash','unpaid','pending_payment','delivery','pending',now()-interval '1 minute')
  RETURNING id INTO order_cash_unpaid;
  PERFORM public.expire_pending_orders();
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_cash_unpaid AND fulfillment_state='expired'
      AND status='cancelled' AND refund_due=false
  ) THEN RAISE EXCEPTION 'Unpaid cash order must expire without a refund.';
  END IF;

  -- Seller withdrawal <= 50,000 HTG is approved but never marked paid.
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(seller,5000000,'seller-auto-approval-50000');
  SET CONSTRAINTS withdrawal_auto_approve_small_seller IMMEDIATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.withdrawal_requests
    WHERE idempotency_key='seller-auto-approval-50000'
      AND status='approved' AND decided_at IS NOT NULL
      AND decided_by IS NULL AND status<>'paid'
      AND note ILIKE '%Approbation automatique VAlex%'
  ) THEN RAISE EXCEPTION 'Seller withdrawal at 50,000 HTG must be auto-approved, not paid.';
  END IF;
  SET CONSTRAINTS withdrawal_auto_approve_small_seller DEFERRED;
  SELECT count(*) INTO approved_count FROM public.test_notifications
  WHERE user_id=seller AND kind='withdrawal_approved';
  IF approved_count <> 1 THEN RAISE EXCEPTION 'Auto-approved seller must receive one notification, got %',approved_count; END IF;

  -- Above threshold remains manual.
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(seller,5000001,'seller-manual-50000-plus');
  SET CONSTRAINTS withdrawal_auto_approve_small_seller IMMEDIATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.withdrawal_requests
    WHERE idempotency_key='seller-manual-50000-plus'
      AND status='requested' AND decided_at IS NULL
  ) THEN RAISE EXCEPTION 'Seller withdrawal above 50,000 HTG must remain manual.'; END IF;
  SET CONSTRAINTS withdrawal_auto_approve_small_seller DEFERRED;

  -- A withdrawal backed by influencer commissions remains manual, even if the user also owns an approved shop.
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(seller_mixed,100000,'seller-with-influencer-commission')
  RETURNING id INTO mixed_withdrawal;
  INSERT INTO public.influencer_commission_payout_allocations(withdrawal_id,status)
  VALUES(mixed_withdrawal,'reserved');
  SET CONSTRAINTS withdrawal_auto_approve_small_seller IMMEDIATE;
  IF NOT EXISTS (
    SELECT 1 FROM public.withdrawal_requests
    WHERE id=mixed_withdrawal AND status='requested'
  ) THEN
    RAISE EXCEPTION 'Mixed seller/influencer withdrawal must remain manual.';
  END IF;
  SET CONSTRAINTS withdrawal_auto_approve_small_seller DEFERRED;

  -- Unapproved shops and blocked sellers never receive automatic approval.
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(seller_pending,100000,'seller-pending-shop');
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(blocked_seller,100000,'seller-blocked');
  INSERT INTO public.withdrawal_requests(user_id,amount_cents,idempotency_key)
  VALUES(influencer,100000,'influencer-manual');
  SET CONSTRAINTS withdrawal_auto_approve_small_seller IMMEDIATE;
  IF EXISTS (
    SELECT 1 FROM public.withdrawal_requests
    WHERE idempotency_key IN ('seller-pending-shop','seller-blocked','influencer-manual')
      AND status<>'requested'
  ) THEN RAISE EXCEPTION 'Ineligible accounts must not be auto-approved.'; END IF;

  SET CONSTRAINTS withdrawal_auto_approve_small_seller DEFERRED;
  RAISE NOTICE 'PASS: 72 hour deadline, automatic expiry/refund routing, pure seller pre-approval, and manual mixed/influencer withdrawals';
END;
$$;
