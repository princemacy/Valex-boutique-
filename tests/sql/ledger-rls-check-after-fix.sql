\set ON_ERROR_STOP on
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
SET ROLE authenticated;
BEGIN;
SELECT public.wallet_test_purchase('wallet-ledger-rls-after-fix',5000);
COMMIT;

-- The buyer still sees only its own ledger line; no client read access was widened.
DO $visible$
DECLARE v_visible integer; v_available bigint;
BEGIN
  SELECT count(*) INTO v_visible
  FROM public.ledger_lines
  WHERE transaction_id=(SELECT id FROM public.ledger_transactions
                        WHERE idempotency_key='wallet-ledger-rls-after-fix');
  IF v_visible<>1 THEN
    RAISE EXCEPTION 'RLS visibility changed: expected one buyer line, got %',v_visible;
  END IF;
  SELECT available_cents INTO v_available
  FROM public.wallet_accounts
  WHERE id='11111111-1111-4111-8111-111111111111';
  IF v_available<>5000 THEN
    RAISE EXCEPTION 'Buyer balance incorrect after ledger purchase: %',v_available;
  END IF;
END
$visible$;
RESET ROLE;

DO $integrity$
DECLARE v_count integer; v_sum bigint; v_clearing bigint; v_is_definer boolean; v_config text[];
BEGIN
  SELECT count(*),coalesce(sum(amount_cents),0)
    INTO v_count,v_sum
  FROM public.ledger_lines
  WHERE transaction_id=(SELECT id FROM public.ledger_transactions
                        WHERE idempotency_key='wallet-ledger-rls-after-fix');
  IF v_count<>2 OR v_sum<>0 THEN
    RAISE EXCEPTION 'Ledger is not balanced: count %, sum %',v_count,v_sum;
  END IF;
  SELECT available_cents INTO v_clearing
  FROM public.wallet_accounts
  WHERE id='22222222-2222-4222-8222-222222222222';
  IF v_clearing<>5000 THEN RAISE EXCEPTION 'Clearing balance incorrect: %',v_clearing; END IF;
  SELECT prosecdef,proconfig INTO v_is_definer,v_config
  FROM pg_proc WHERE oid='public.ledger_check_balanced()'::regprocedure;
  IF v_is_definer IS DISTINCT FROM true THEN RAISE EXCEPTION 'Ledger validator must be SECURITY DEFINER'; END IF;
  IF NOT coalesce(v_config @> ARRAY['row_security=off'],false) THEN
    RAISE EXCEPTION 'Ledger validator must use row_security=off: %',v_config;
  END IF;
  IF has_function_privilege('authenticated','public.ledger_check_balanced()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated clients must not execute the trigger function directly';
  END IF;
END
$integrity$;
