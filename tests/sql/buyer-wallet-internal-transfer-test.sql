DO $$
DECLARE
  sender uuid := '11111111-1111-4111-8111-111111111111';
  recipient uuid := '22222222-2222-4222-8222-222222222222';
  sender_two uuid := '33333333-3333-4333-8333-333333333333';
  result jsonb;
  duplicate_result jsonb;
  sender_balance bigint;
  recipient_balance bigint;
  fee bigint;
  transfer_count integer;
  mismatch_caught boolean := false;
  second_result jsonb;
BEGIN
  INSERT INTO public.profiles(id, username) VALUES
    (sender, 'sender-test'),
    (recipient, 'recipient-test'),
    (sender_two, 'sender-two-test');
  INSERT INTO public.buyer_wallets(user_id, balance_cents) VALUES
    (sender, 100000),
    (recipient, 1000),
    (sender_two, 20000);

  PERFORM set_config('request.jwt.claim.sub', sender::text, true);
  result := public.buyer_wallet_internal_transfer(sender, 'recipient-test', 10000, 'test-idempotency-0001');

  IF (result->>'fee_cents')::bigint <> 500 THEN
    RAISE EXCEPTION 'Expected 5 percent fee (500 cents), got %', result->>'fee_cents';
  END IF;
  IF (result->>'net_cents')::bigint <> 9500 THEN
    RAISE EXCEPTION 'Expected net 9500 cents, got %', result->>'net_cents';
  END IF;

  SELECT balance_cents INTO sender_balance FROM public.buyer_wallets WHERE user_id = sender;
  SELECT balance_cents INTO recipient_balance FROM public.buyer_wallets WHERE user_id = recipient;
  SELECT fee_cents INTO fee FROM public.valex_internal_transfer_fees;
  IF sender_balance <> 90000 OR recipient_balance <> 10500 OR fee <> 500 THEN
    RAISE EXCEPTION 'Unexpected balances/fee: sender %, recipient %, fee %', sender_balance, recipient_balance, fee;
  END IF;

  BEGIN
    PERFORM public.buyer_wallet_internal_transfer(sender, 'recipient-test', 12000, 'test-idempotency-0001');
  EXCEPTION WHEN raise_exception THEN
    mismatch_caught := true;
  END;
  IF NOT mismatch_caught THEN
    RAISE EXCEPTION 'Reusing a sender key with a different amount must fail';
  END IF;

  duplicate_result := public.buyer_wallet_internal_transfer(sender, 'recipient-test', 10000, 'test-idempotency-0001');
  IF coalesce((duplicate_result->>'duplicate')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Repeated idempotency key must return duplicate=true';
  END IF;
  SELECT balance_cents INTO sender_balance FROM public.buyer_wallets WHERE user_id = sender;
  SELECT balance_cents INTO recipient_balance FROM public.buyer_wallets WHERE user_id = recipient;
  SELECT count(*) INTO transfer_count FROM public.buyer_wallet_transfers;
  IF sender_balance <> 90000 OR recipient_balance <> 10500 OR transfer_count <> 1 THEN
    RAISE EXCEPTION 'Idempotent retry changed balances or created a second transfer';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', sender_two::text, true);
  second_result := public.buyer_wallet_internal_transfer(sender_two, 'recipient-test', 10000, 'test-idempotency-0001');
  IF coalesce((second_result->>'duplicate')::boolean, false) IS NOT FALSE THEN
    RAISE EXCEPTION 'The same idempotency key must be isolated by sender';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.buyer_wallet_internal_transfer(uuid,text,bigint,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must be allowed to execute the transfer RPC';
  END IF;
  IF has_function_privilege('anon', 'public.buyer_wallet_internal_transfer(uuid,text,bigint,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not be allowed to execute the transfer RPC';
  END IF;

  -- Buyer withdrawal: 500 HTG gross debit, 25 HTG fee retained, 475 HTG sent to MonCash.
  result := public.buyer_wallet_withdraw_create(sender, 'buyer-withdraw-test-0001', 50000, 'moncash', '+50912345678', 2500);
  IF (result->>'fee_cents')::bigint <> 2500 OR (result->>'total_debit_cents')::bigint <> 50000 OR (result->>'amount_cents')::bigint <> 47500 THEN
    RAISE EXCEPTION 'Buyer withdrawal must charge exactly 5 percent.';
  END IF;
  SELECT balance_cents INTO sender_balance FROM public.buyer_wallets WHERE user_id = sender;
  IF sender_balance <> 40000 THEN
    RAISE EXCEPTION 'Buyer withdrawal must debit 50000 cents; balance is %', sender_balance;
  END IF;

  -- Seller withdrawal quote: 5 percent. The wallet override must not force 5 percent onto sales.
  result := public.fee_quote('withdrawal', 10000, false, false);
  IF (result->>'total_fee_cents')::bigint <> 500 OR (result->>'net_cents')::bigint <> 9500 THEN
    RAISE EXCEPTION 'Seller withdrawal quote must be 5 percent.';
  END IF;
  result := public.fee_quote('sale', 10000, false, false);
  IF (result->>'total_fee_cents')::bigint = 500 THEN
    RAISE EXCEPTION 'The wallet 5 percent rule must not overwrite the marketplace sale fee.';
  END IF;

  RAISE NOTICE 'PASS: 5 percent transfer fee, sender-scoped idempotency, mismatched retry rejection, balances, and grants';
END;
$$;
