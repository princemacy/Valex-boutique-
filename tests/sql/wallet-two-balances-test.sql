DO $tests$
DECLARE
  v_user1 uuid := '11111111-1111-4111-8111-111111111111';
  v_user2 uuid := '22222222-2222-4222-8222-222222222222';
  v_wallet jsonb;
  v_result jsonb;
  v_duplicate jsonb;
  v_withdrawal uuid;
  v_transfer_count integer;
  v_available bigint;
  v_blocked bigint;
  v_error text;
  v_revenue bigint;
  v_clearing bigint;
  v_admin_logs integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',v_user1::text,true);

  -- Legacy balance and open withdrawal are transferred losslessly.
  v_wallet := public.my_buyer_wallet();
  IF (v_wallet->>'available_cents')::bigint <> 19000
     OR (v_wallet->>'blocked_cents')::bigint <> 10500
     OR (v_wallet->>'total_cents')::bigint <> 29500 THEN
    RAISE EXCEPTION 'Backfill incorrect: %',v_wallet;
  END IF;
  IF (SELECT balance_cents FROM public.buyer_wallets WHERE user_id=v_user1) <> 0 THEN
    RAISE EXCEPTION 'La table historique conserve encore un solde actif.';
  END IF;
  IF (SELECT status FROM public.buyer_wallet_transactions
      WHERE idempotency_key='buyer-withdrawal:legacy-withdrawal-001') <> 'pending' THEN
    RAISE EXCEPTION 'Le retrait historique doit être marqué en attente.';
  END IF;

  -- Blocked money cannot fund a purchase.
  v_error := NULL;
  BEGIN
    PERFORM public.buyer_wallet_post(v_user1,'blocked-funds-purchase','purchase',20000,
      'wallet_purchase','purchase-over-available',NULL,NULL,'Tentative de test');
  EXCEPTION WHEN OTHERS THEN
    v_error := SQLERRM;
  END;
  IF v_error IS NULL OR v_error NOT LIKE 'Solde disponible insuffisant%' THEN
    RAISE EXCEPTION 'Les fonds bloqués ont pu financer un achat ou le mauvais message a été levé : %',v_error;
  END IF;

  -- Refusing the old pending withdrawal releases blocked funds to available.
  v_result := public.buyer_wallet_withdraw_settle(
    'dddddddd-dddd-4ddd-8ddd-ddddddddddd4','rejected',
    NULL,NULL,'failed','Test isolé : retrait historique refusé'
  );
  v_wallet := public.my_buyer_wallet();
  IF (v_wallet->>'available_cents')::bigint <> 29500
     OR (v_wallet->>'blocked_cents')::bigint <> 0
     OR (v_result->>'refunded_cents')::bigint <> 10500 THEN
    RAISE EXCEPTION 'Restitution du retrait historique incorrecte : % / %',v_wallet,v_result;
  END IF;

  -- Top-up and purchase operate on available funds and write the ledger.
  PERFORM public.buyer_wallet_post(v_user1,'test-topup-one','topup',10000,
    'wallet_funding','test-topup-one','tranzak','event-test-one','Recharge simulée');
  PERFORM public.buyer_wallet_post(v_user1,'test-purchase-one','purchase',20000,
    'wallet_purchase','test-purchase-one',NULL,NULL,'Achat simulé');

  -- The current internal transfer commission remains 3.5%.
  v_result := public.buyer_wallet_internal_transfer(v_user1,'buyer-two',5000,'test-transfer-0001');
  IF (v_result->>'fee_cents')::bigint <> 175
     OR (v_result->>'net_cents')::bigint <> 4825 THEN
    RAISE EXCEPTION 'Frais de transfert incorrects : %',v_result;
  END IF;
  v_duplicate := public.buyer_wallet_internal_transfer(v_user1,'buyer-two',5000,'test-transfer-0001');
  IF coalesce((v_duplicate->>'duplicate')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Le transfert répété doit être idempotent.';
  END IF;
  SELECT count(*) INTO v_transfer_count FROM public.buyer_wallet_transfers;
  IF v_transfer_count <> 1 THEN RAISE EXCEPTION 'Un transfert dupliqué a été créé.'; END IF;

  -- A withdrawal moves amount + 5% service fee into blocked until settlement.
  v_result := public.buyer_wallet_withdraw_create(
    v_user1,'test-withdrawal-paid-001',10000,'natcash','+50912345678',0
  );
  v_withdrawal := (v_result->>'request_id')::uuid;
  IF (v_result->>'fee_cents')::bigint <> 500
     OR (v_result->>'balance_cents')::bigint <> 4000
     OR (v_result->>'blocked_cents')::bigint <> 10500 THEN
    RAISE EXCEPTION 'La mise en réserve du retrait est incorrecte : %',v_result;
  END IF;

  v_result := public.buyer_wallet_withdraw_settle(
    v_withdrawal,'paid','tranzak-payout-test-001','VALEX-WD-TEST-001','completed',
    'Test isolé : paiement externe confirmé'
  );
  v_wallet := public.my_buyer_wallet();
  IF (v_wallet->>'available_cents')::bigint <> 4000
     OR (v_wallet->>'blocked_cents')::bigint <> 0
     OR (v_result->>'status') <> 'paid' THEN
    RAISE EXCEPTION 'Le règlement du retrait payé est incorrect : % / %',v_wallet,v_result;
  END IF;

  SELECT available_cents INTO v_revenue FROM public.wallet_accounts WHERE account_code='valex_revenue';
  SELECT available_cents INTO v_clearing FROM public.wallet_accounts WHERE account_code='withdrawal_clearing';
  IF v_revenue <> 675 OR v_clearing <> 10000 THEN
    RAISE EXCEPTION 'Les écritures de frais/retrait sont incorrectes : revenu %, décaissement %',v_revenue,v_clearing;
  END IF;

  -- The QG cancellation path also releases a blocked withdrawal, without minting.
  PERFORM set_config('request.jwt.claim.sub',v_user2::text,true);
  PERFORM public.buyer_wallet_post(v_user2,'test-topup-two','topup',10000,
    'wallet_funding','test-topup-two','tranzak','event-test-two','Recharge simulée');
  v_result := public.buyer_wallet_withdraw_create(
    v_user2,'test-withdrawal-cancel-001',7500,'moncash','+50987654321',0
  );
  v_withdrawal := (v_result->>'request_id')::uuid;
  IF (v_result->>'blocked_cents')::bigint <> 7875 THEN
    RAISE EXCEPTION 'Le retrait QG ne réserve pas correctement les deux soldes : %',v_result;
  END IF;

  PERFORM set_config('valex.test.admin','true',true);
  v_result := public.admin_qg_buyer_withdrawal_decide(
    v_withdrawal,'cancelled',NULL,'Test isolé : annulation par le QG'
  );
  v_wallet := public.my_buyer_wallet();
  IF (v_wallet->>'available_cents')::bigint <> 10000
     OR (v_wallet->>'blocked_cents')::bigint <> 0
     OR (v_result->>'status') <> 'cancelled' THEN
    RAISE EXCEPTION 'L’annulation QG n’a pas libéré les fonds : % / %',v_wallet,v_result;
  END IF;
  SELECT count(*) INTO v_admin_logs FROM public.admin_logs WHERE target_id=v_withdrawal;
  IF v_admin_logs <> 1 THEN RAISE EXCEPTION 'Le journal d’audit QG est absent.'; END IF;

  -- QG snapshot must report role slices from unified accounts, not the legacy balance table.
  IF position('from public.buyer_wallets' in pg_get_functiondef('public.admin_qg_snapshot(integer)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Le tableau QG lit encore l’ancien solde acheteur.';
  END IF;
  IF position('from public.wallet_accounts' in pg_get_functiondef('public.admin_qg_snapshot(integer)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Le tableau QG ne lit pas le portefeuille unifié.';
  END IF;

  -- The old buyer balance table is audit-only after the migration.
  IF has_table_privilege('service_role','public.buyer_wallets','INSERT')
     OR has_table_privilege('service_role','public.buyer_wallets','UPDATE')
     OR has_table_privilege('service_role','public.buyer_wallets','DELETE')
     OR has_table_privilege('service_role','public.buyer_wallets','TRUNCATE') THEN
    RAISE EXCEPTION 'service_role peut encore modifier l’ancienne table des soldes acheteurs.';
  END IF;
  IF has_table_privilege('authenticated','public.buyer_wallets','UPDATE') THEN
    RAISE EXCEPTION 'authenticated peut modifier l’ancienne table des soldes acheteurs.';
  END IF;

  -- Public access stays closed; only authenticated users can read their own wallet.
  IF has_function_privilege('anon','public.my_buyer_wallet()','EXECUTE') THEN
    RAISE EXCEPTION 'anon ne doit pas pouvoir lire un portefeuille.';
  END IF;
  IF NOT has_function_privilege('authenticated','public.my_buyer_wallet()','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated doit pouvoir lire son portefeuille.';
  END IF;
  IF has_function_privilege('authenticated','public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated ne doit pas pouvoir créditer directement un portefeuille.';
  END IF;
  IF NOT has_function_privilege('service_role','public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role doit pouvoir poster les transactions confirmées.';
  END IF;
  IF has_function_privilege('anon','public.buyer_wallet_internal_transfer(uuid,text,bigint,text)','EXECUTE') THEN
    RAISE EXCEPTION 'anon ne doit pas pouvoir effectuer un transfert.';
  END IF;
  IF NOT has_function_privilege('authenticated','public.buyer_wallet_internal_transfer(uuid,text,bigint,text)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated doit pouvoir effectuer un transfert autorisé.';
  END IF;
  IF has_function_privilege('authenticated','public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated ne doit pas appeler directement la création sécurisée de retrait.';
  END IF;
  IF NOT has_function_privilege('service_role','public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role doit pouvoir créer une demande après vérification serveur.';
  END IF;

  RAISE NOTICE 'PASS: unification, available/blocked separation, spend protection, 3.5%% transfer fee, 5%% withdrawal reserve, settlement/refund, QG audit, and grants';
END;
$tests$;
