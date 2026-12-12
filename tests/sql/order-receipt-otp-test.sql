DO $$
DECLARE
  buyer uuid := '11111111-1111-4111-8111-111111111111';
  seller uuid := '22222222-2222-4222-8222-222222222222';
  order_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  early_order uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  issued jsonb;
  v_notification_id uuid;
  push_count integer;
  result text;
  failed boolean := false;
BEGIN
  INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
    (buyer,'buyer@example.com',now()),(seller,'seller@example.com',now());

  INSERT INTO public.orders(
    id,buyer_id,shop_id,number,status,payment_method,payment_status,
    fulfillment_state,seller_decision,delivery_mode
  ) VALUES (
    order_id,buyer,'33333333-3333-4333-8333-333333333333','VA-OTP-001',
    'shipped','online','paid','in_transit','accepted','delivery'
  );
  INSERT INTO public.order_secrets(order_id,receipt_code_hash)
  VALUES(order_id,private.valex_code_hash('654321'));
  INSERT INTO public.wallet_holds(order_id,status) VALUES(order_id,'held');

  -- The seller's receipt code moves the order to buyer-confirmation state,
  -- not to delivered/paid.
  PERFORM set_config('test.user_id',seller::text,true);
  result := public.order_action(order_id,'deliver','654321',NULL);
  IF result <> 'deliver' THEN RAISE EXCEPTION 'Seller delivery action did not return deliver.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_id AND status='shipped'
      AND fulfillment_state='delivered_pending_confirmation'
  ) THEN RAISE EXCEPTION 'Seller delivery must wait for buyer confirmation.'; END IF;

  -- Legacy buyer "received" action is blocked, so it cannot trigger payouts.
  PERFORM set_config('test.user_id',buyer::text,true);
  BEGIN
    PERFORM public.order_action(order_id,'received',NULL,NULL);
  EXCEPTION WHEN OTHERS THEN
    failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'Legacy received action must be rejected.'; END IF;

  -- OTP cannot be issued while the parcel is only in transit.
  INSERT INTO public.orders(
    id,buyer_id,shop_id,number,status,payment_method,payment_status,
    fulfillment_state,seller_decision,delivery_mode
  ) VALUES (
    early_order,buyer,'33333333-3333-4333-8333-333333333333','VA-OTP-002',
    'shipped','online','paid','in_transit','accepted','delivery'
  );
  failed := false;
  BEGIN
    PERFORM public.order_issue_otp(early_order);
  EXCEPTION WHEN OTHERS THEN
    failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'OTP must not be issued before seller reports delivery.'; END IF;

  -- The OTP is sent by email and queued for transactional delivery.
  issued := public.order_issue_otp(order_id);
  IF issued->>'sent' <> 'true' OR issued->>'email' <> 'b****@example.com' THEN
    RAISE EXCEPTION 'Email OTP response is not valid: %',issued;
  END IF;
  SELECT id INTO v_notification_id
  FROM public.notifications
  WHERE user_id=buyer AND kind='order_receipt_otp'
  ORDER BY created_at DESC LIMIT 1;
  IF v_notification_id IS NULL THEN RAISE EXCEPTION 'OTP notification missing.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.notification_outbox
    WHERE notification_outbox.notification_id=v_notification_id AND channel='email' AND status='pending'
  ) THEN RAISE EXCEPTION 'OTP email was not queued.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE id=v_notification_id AND body LIKE '%123456%'
  ) THEN RAISE EXCEPTION 'OTP code missing from the private buyer notification/email body.'; END IF;

  -- The OTP is never placed in Web Push, even if a device is subscribed.
  INSERT INTO public.push_subscriptions(user_id,endpoint,p256dh,auth)
  VALUES(buyer,'https://push.example.test/sub','p256dh','auth');
  PERFORM public.notify_user(
    buyer,'system_test','Test push','Test notification',
    'test-push-otp-check',jsonb_build_object()
  );
  SELECT count(*) INTO push_count FROM public.push_due(10);
  IF push_count <> 1 THEN RAISE EXCEPTION 'Only the non-OTP test notification should be pushed, got %',push_count; END IF;
  IF EXISTS (
    SELECT 1 FROM public.notification_deliveries
    WHERE notification_deliveries.notification_id=v_notification_id
  ) THEN RAISE EXCEPTION 'OTP must never enter push delivery queue.'; END IF;

  -- Wrong code is rejected; correct email code consumes the OTP and releases funds.
  result := public.order_confirm_receipt(order_id,'000000');
  IF result <> 'incorrect' THEN RAISE EXCEPTION 'Wrong OTP must be rejected.'; END IF;
  result := public.order_confirm_receipt(order_id,'123456');
  IF result <> 'confirmed_received' THEN RAISE EXCEPTION 'Correct OTP did not confirm receipt.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id=order_id AND status='delivered' AND fulfillment_state='confirmed_received'
  ) THEN RAISE EXCEPTION 'Order was not moved to confirmed_received.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.test_wallet_releases WHERE order_id=order_id) THEN
    RAISE EXCEPTION 'Online wallet hold was not released after OTP confirmation.';
  END IF;

  failed := false;
  BEGIN
    PERFORM public.order_confirm_receipt(order_id,'123456');
  EXCEPTION WHEN OTHERS THEN
    failed := true;
  END;
  IF NOT failed THEN RAISE EXCEPTION 'A consumed OTP must not be reusable.'; END IF;

  RAISE NOTICE 'PASS: seller handoff, buyer email OTP, no pre-delivery confirmation, no OTP push, one-time wallet release';
END;
$$;
