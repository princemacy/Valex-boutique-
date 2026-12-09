DO $$
DECLARE
  sender uuid := '11111111-1111-4111-8111-111111111111';
  recipient uuid := '22222222-2222-4222-8222-222222222222';
  result jsonb;
  duplicate_result jsonb;
  sender_balance bigint;
  recipient_balance bigint;
  fee bigint;
  transfer_count integer;
BEGIN
  INSERT INTO public.profiles(id, username) VALUES
    (sender, 'sender-test'),
    (recipient, 'recipient-test');
  INSERT INTO public.buyer_wallets(user_id, balance_cents) VALUES
    (sender, 50000),
    (recipient, 1000);

  PERFORM set_config('request.jwt.claim.sub', sender::text, true);
  result := public.buyer_wallet_internal_transfer(sender, 'recipient-test', 10000, 'test-idempotency-0001');

  IF (result->>'fee_cents')::bigint <> 50 THEN
    RAISE EXCEPTION 'Expected 50 basis points fee (50 cents), got %', result->>'fee_cents';
  END IF;
  IF (result->>'net_cents')::bigint <> 9950 THEN
    RAISE EXCEPTION 'Expected net 9950 cents, got %', result->>'net_cents';
  END IF;

  SELECT balance_cents INTO sender_balance FROM public.buyer_wallets WHERE user_id = sender;
  SELECT balance_cents INTO recipient_balance FROM public.buyer_wallets WHERE user_id = recipient;
  SELECT fee_cents INTO fee FROM public.valex_internal_transfer_fees;
  IF sender_balance <> 40000 OR recipient_balance <> 10950 OR fee <> 50 THEN
    RAISE EXCEPTION 'Unexpected balances/fee: sender %, recipient %, fee %', sender_balance, recipient_balance, fee;
  END IF;

  duplicate_result := public.buyer_wallet_internal_transfer(sender, 'recipient-test', 10000, 'test-idempotency-0001');
  IF coalesce((duplicate_result->>'duplicate')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Repeated idempotency key must return duplicate=true';
  END IF;
  SELECT balance_cents INTO sender_balance FROM public.buyer_wallets WHERE user_id = sender;
  SELECT balance_cents INTO recipient_balance FROM public.buyer_wallets WHERE user_id = recipient;
  SELECT count(*) INTO transfer_count FROM public.buyer_wallet_transfers;
  IF sender_balance <> 40000 OR recipient_balance <> 10950 OR transfer_count <> 1 THEN
    RAISE EXCEPTION 'Idempotent retry changed balances or created a second transfer';
  END IF;

  RAISE NOTICE 'PASS: 0.50% internal transfer fee, net amount, balances, and idempotency';
END;
$$;
