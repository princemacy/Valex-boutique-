-- VALEX 2026-12-19
-- Unify buyer and seller money in wallet_accounts.
-- Each user has one wallet with two accounting buckets: available and blocked.
-- The legacy buyer_wallets table remains only as historical audit storage; its
-- balance is zeroed after a balanced journal migration.
--
-- Important: available is the only bucket that may fund purchases, transfers,
-- and withdrawals. Blocked funds are reserved for pending seller orders and
-- pending withdrawals until they are released or paid out.

DO $migration$
DECLARE
  r record;
  v_account uuid;
  v_clearing uuid;
  v_available bigint;
  v_pending bigint;
BEGIN
  v_clearing := public.platform_account('valex_clearing');
  IF v_clearing IS NULL THEN
    RAISE EXCEPTION 'Le compte de compensation VALEX est absent; migration interrompue.';
  END IF;

  FOR r IN
    SELECT user_id
    FROM public.buyer_wallets
    UNION
    SELECT user_id
    FROM public.buyer_wallet_withdrawals
    WHERE status IN ('requested','processing')
    ORDER BY user_id
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = r.user_id) THEN
      RAISE EXCEPTION 'Profil manquant pour le portefeuille utilisateur %; migration interrompue.', r.user_id;
    END IF;

    SELECT coalesce(b.balance_cents,0)
      INTO v_available
    FROM (SELECT r.user_id AS user_id) u
    LEFT JOIN public.buyer_wallets b ON b.user_id = u.user_id;

    SELECT coalesce(sum(w.amount_cents + w.fee_cents),0)
      INTO v_pending
    FROM public.buyer_wallet_withdrawals w
    WHERE w.user_id = r.user_id
      AND w.status IN ('requested','processing');

    v_account := public.wallet_account_for(r.user_id);

    IF v_available > 0 THEN
      PERFORM public.ledger_post(
        'buyer-wallet-unification-available:' || r.user_id::text,
        'adjustment',
        v_available,
        jsonb_build_array(
          jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', -v_available),
          jsonb_build_object('account_id', v_account, 'bucket', 'available', 'amount_cents', v_available)
        ),
        NULL, NULL,
        'Migration du solde acheteur historique vers le portefeuille VALEX unifié',
        NULL
      );
    END IF;

    IF v_pending > 0 THEN
      PERFORM public.ledger_post(
        'buyer-wallet-unification-blocked:' || r.user_id::text,
        'settlement',
        v_pending,
        jsonb_build_array(
          jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', -v_pending),
          jsonb_build_object('account_id', v_account, 'bucket', 'blocked', 'amount_cents', v_pending)
        ),
        NULL, NULL,
        'Réservation des retraits acheteurs encore en attente lors de l’unification',
        NULL
      );

      UPDATE public.buyer_wallet_transactions
      SET status = 'pending'
      WHERE idempotency_key IN (
        SELECT 'buyer-withdrawal:' || w.idempotency_key
        FROM public.buyer_wallet_withdrawals w
        WHERE w.user_id = r.user_id
          AND w.status IN ('requested','processing')
      );
    END IF;
  END LOOP;

  -- Keep the legacy table and its transaction history for audit, but prevent
  -- the old single-balance model from remaining a second source of truth.
  UPDATE public.buyer_wallets
  SET balance_cents = 0,
      updated_at = now()
  WHERE balance_cents <> 0;
END;
$migration$;

COMMENT ON TABLE public.buyer_wallets IS
  'Legacy audit table retained for historical buyer-wallet records. Current available and blocked funds live only in wallet_accounts.';
COMMENT ON COLUMN public.buyer_wallets.balance_cents IS
  'Deprecated legacy balance. Current balance is wallet_accounts.available_cents plus wallet_accounts.blocked_cents.';

-- Make the old single-balance table audit-only. All runtime balance movements
-- now go through wallet_accounts and the balanced ledger.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON TABLE public.buyer_wallets
  FROM anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.my_buyer_wallet()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  a public.wallet_accounts%rowtype;
  v_available bigint := 0;
  v_blocked bigint := 0;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous.';
  END IF;

  SELECT * INTO a
  FROM public.wallet_accounts
  WHERE user_id = me;

  IF FOUND THEN
    v_available := greatest(coalesce(a.available_cents,0),0);
    v_blocked := greatest(coalesce(a.blocked_cents,0),0);
  END IF;

  RETURN jsonb_build_object(
    'currency', 'HTG',
    -- Backward-compatible fields: balance is deliberately the spendable balance.
    'balance_cents', v_available,
    'balance_gds', v_available::numeric / 100,
    'available_cents', v_available,
    'available_gds', v_available::numeric / 100,
    'blocked_cents', v_blocked,
    'blocked_gds', v_blocked::numeric / 100,
    'total_cents', v_available + v_blocked,
    'total_gds', (v_available + v_blocked)::numeric / 100,
    'withdrawable_cents', v_available,
    'holds_cents', v_blocked
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.my_buyer_wallet() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_buyer_wallet() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.buyer_wallet_post(
  p_user uuid,
  p_key text,
  p_type text,
  p_amount_cents bigint,
  p_purpose text,
  p_reference_id text DEFAULT NULL,
  p_provider text DEFAULT NULL,
  p_provider_event_id text DEFAULT NULL,
  p_memo text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  old public.buyer_wallet_transactions%rowtype;
  v_account uuid;
  v_account_row public.wallet_accounts%rowtype;
  v_clearing uuid;
  v_kind text;
  v_lines jsonb;
  v_balance bigint;
  v_ledger_id uuid;
BEGIN
  IF p_user IS NULL OR p_key IS NULL OR length(trim(p_key)) < 8
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'Paramètres de transaction invalides.';
  END IF;

  IF p_type NOT IN ('topup','purchase','refund','adjustment') THEN
    RAISE EXCEPTION 'Type de transaction invalide.';
  END IF;

  IF p_type = 'topup'
     AND (p_provider NOT IN ('kobara','tranzak') OR p_provider_event_id IS NULL) THEN
    RAISE EXCEPTION 'Recharge non confirmée par un prestataire autorisé.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_key, 0));

  SELECT * INTO old
  FROM public.buyer_wallet_transactions
  WHERE idempotency_key = p_key;

  IF FOUND THEN
    IF old.user_id IS DISTINCT FROM p_user
       OR old.transaction_type IS DISTINCT FROM p_type
       OR old.amount_cents IS DISTINCT FROM p_amount_cents THEN
      RAISE EXCEPTION 'Cette clé de transaction est déjà utilisée avec un autre contenu.';
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'balance_cents', old.balance_after_cents
    );
  END IF;

  v_account := public.wallet_account_for(p_user);
  SELECT * INTO v_account_row
  FROM public.wallet_accounts
  WHERE id = v_account
  FOR UPDATE;

  IF NOT FOUND OR v_account_row.currency <> 'HTG' THEN
    RAISE EXCEPTION 'Portefeuille VALEX indisponible.';
  END IF;

  v_clearing := public.platform_account('valex_clearing');
  IF v_clearing IS NULL THEN
    RAISE EXCEPTION 'Compte de compensation VALEX indisponible.';
  END IF;

  IF p_type = 'purchase' THEN
    IF v_account_row.available_cents < p_amount_cents THEN
      RAISE EXCEPTION 'Solde disponible insuffisant pour cet achat.';
    END IF;

    v_kind := 'settlement';
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_account, 'bucket', 'available', 'amount_cents', -p_amount_cents),
      jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', p_amount_cents)
    );
  ELSE
    v_kind := CASE p_type
      WHEN 'topup' THEN 'deposit'
      WHEN 'refund' THEN 'refund'
      ELSE 'adjustment'
    END;

    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', -p_amount_cents),
      jsonb_build_object('account_id', v_account, 'bucket', 'available', 'amount_cents', p_amount_cents)
    );
  END IF;

  v_ledger_id := public.ledger_post(
    'buyer-wallet-post:' || p_key,
    v_kind,
    p_amount_cents,
    v_lines,
    NULL,
    NULL,
    coalesce(nullif(trim(p_memo),''), 'Mouvement portefeuille VALEX'),
    auth.uid()
  );

  SELECT available_cents INTO v_balance
  FROM public.wallet_accounts
  WHERE id = v_account;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, status, purpose, reference_id,
    provider, provider_event_id, memo
  )
  VALUES (
    p_user, p_key, p_type, p_amount_cents,
    v_balance, 'posted', p_purpose, p_reference_id,
    p_provider, p_provider_event_id, p_memo
  );

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'balance_cents', v_balance,
    'ledger_transaction_id', v_ledger_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.buyer_wallet_internal_transfer(
  p_sender uuid,
  p_recipient_username text,
  p_gross_cents bigint,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  sender uuid := auth.uid();
  recipient uuid;
  uname text;
  fee bigint;
  net bigint;
  sender_available bigint;
  recipient_available bigint;
  sender_account uuid;
  recipient_account uuid;
  revenue_account uuid;
  transfer_id uuid;
  existing public.buyer_wallet_transfers%rowtype;
  recipient_key text := trim(coalesce(p_recipient_username,''));
  account_number_key text;
BEGIN
  IF sender IS NULL OR p_sender IS DISTINCT FROM sender THEN
    RAISE EXCEPTION 'Authentification invalide.';
  END IF;

  IF p_gross_cents IS NULL OR p_gross_cents < 100 OR p_gross_cents > 100000000 THEN
    RAISE EXCEPTION 'Transfert autorisé de 1 à 1 000 000 HTG.';
  END IF;

  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 12 THEN
    RAISE EXCEPTION 'Référence de transfert invalide.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = sender AND coalesce(is_blocked,false) = true
  ) THEN
    RAISE EXCEPTION 'Ce compte ne peut pas effectuer de transfert.';
  END IF;

  -- Accept either "1234567" or the exact displayed value "+(487) 1234567".
  IF recipient_key ~ '^[+][(]487[)][[:space:]]*[1-9][0-9]{6}$' THEN
    account_number_key := regexp_replace(recipient_key, '^[+][(]487[)][[:space:]]*', '');
  ELSIF recipient_key ~ '^[1-9][0-9]{6}$' THEN
    account_number_key := recipient_key;
  ELSE
    account_number_key := NULL;
  END IF;

  SELECT id, username
  INTO recipient, uname
  FROM public.profiles
  WHERE (
    (account_number_key IS NOT NULL AND valex_number = account_number_key)
    OR lower(username) = lower(regexp_replace(recipient_key, '^@', ''))
  )
    AND coalesce(is_blocked,false) = false
  ORDER BY CASE
    WHEN account_number_key IS NOT NULL AND valex_number = account_number_key THEN 0
    ELSE 1
  END
  LIMIT 1;

  IF recipient IS NULL THEN
    RAISE EXCEPTION 'Compte destinataire introuvable ou indisponible.';
  END IF;
  IF recipient = sender THEN
    RAISE EXCEPTION 'Vous ne pouvez pas vous envoyer de l’argent à vous-même.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(sender::text || ':' || p_idempotency_key, 0));

  SELECT * INTO existing
  FROM public.buyer_wallet_transfers
  WHERE sender_id = sender AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF existing.recipient_id IS DISTINCT FROM recipient
       OR existing.gross_cents IS DISTINCT FROM p_gross_cents THEN
      RAISE EXCEPTION 'Cette référence est déjà associée à un autre transfert.';
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'transfer_id', existing.id,
      'gross_cents', existing.gross_cents,
      'fee_cents', existing.fee_cents,
      'net_cents', existing.net_cents
    );
  END IF;

  -- Production rule: VALEX keeps 3.5% on an internal transfer.
  fee := round(p_gross_cents * 350 / 10000.0)::bigint;
  net := p_gross_cents - fee;
  IF net <= 0 THEN
    RAISE EXCEPTION 'Montant net invalide.';
  END IF;

  sender_account := public.wallet_account_for(sender);
  recipient_account := public.wallet_account_for(recipient);
  revenue_account := public.platform_account('valex_revenue');

  IF revenue_account IS NULL THEN
    RAISE EXCEPTION 'Compte de revenus VALEX indisponible.';
  END IF;

  -- Lock in user-id order so opposite-direction transfers cannot deadlock.
  PERFORM 1
  FROM public.wallet_accounts
  WHERE id IN (sender_account, recipient_account)
  ORDER BY user_id
  FOR UPDATE;

  SELECT available_cents INTO sender_available
  FROM public.wallet_accounts WHERE id = sender_account;

  SELECT available_cents INTO recipient_available
  FROM public.wallet_accounts WHERE id = recipient_account;

  IF sender_available < p_gross_cents THEN
    RAISE EXCEPTION 'Solde disponible insuffisant pour le transfert et les frais VALEX.';
  END IF;

  INSERT INTO public.buyer_wallet_transfers(
    idempotency_key, sender_id, recipient_id, gross_cents, fee_cents, net_cents
  )
  VALUES (p_idempotency_key, sender, recipient, p_gross_cents, fee, net)
  RETURNING id INTO transfer_id;

  PERFORM public.ledger_post(
    'buyer-wallet-transfer:' || sender::text || ':' || p_idempotency_key,
    'settlement',
    p_gross_cents,
    jsonb_build_array(
      jsonb_build_object('account_id', sender_account, 'bucket', 'available', 'amount_cents', -p_gross_cents),
      jsonb_build_object('account_id', recipient_account, 'bucket', 'available', 'amount_cents', net),
      jsonb_build_object('account_id', revenue_account, 'bucket', 'available', 'amount_cents', fee)
    ),
    NULL,
    NULL,
    'Transfert interne VALEX · commission 3,5 % retenue',
    sender
  );

  INSERT INTO public.valex_internal_transfer_fees(transfer_id, fee_cents)
  VALUES (transfer_id, fee);

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, purpose, reference_id, memo
  )
  VALUES
    (
      sender, 'wallet-transfer-out:' || transfer_id::text, 'transfer_sent',
      p_gross_cents, sender_available - p_gross_cents,
      'internal_transfer', transfer_id::text,
      'Transfert interne VALEX · commission 3,5 % retenue'
    ),
    (
      recipient, 'wallet-transfer-in:' || transfer_id::text, 'transfer_received',
      net, recipient_available + net,
      'internal_transfer', transfer_id::text,
      'Transfert reçu via VALEX · montant net'
    );

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'transfer_id', transfer_id,
    'gross_cents', p_gross_cents,
    'fee_cents', fee,
    'net_cents', net
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_internal_transfer(uuid,text,bigint,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_internal_transfer(uuid,text,bigint,text)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.buyer_wallet_withdraw_create(
  p_user uuid,
  p_key text,
  p_amount_cents bigint,
  p_method text,
  p_phone text,
  p_fee_cents bigint DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  x public.buyer_wallet_withdrawals%rowtype;
  pending_id uuid;
  v_account uuid;
  v_account_row public.wallet_accounts%rowtype;
  v_total bigint;
  v_fee bigint;
  v_new_available bigint;
  v_new_blocked bigint;
BEGIN
  IF p_user IS NULL OR p_key IS NULL OR length(trim(p_key)) < 12 THEN
    RAISE EXCEPTION 'Identifiant de demande invalide.';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents < 7500 OR p_amount_cents > 7500000 THEN
    RAISE EXCEPTION 'Montant de retrait invalide. Limite : 75 à 75 000 GDS.';
  END IF;
  IF p_method NOT IN ('moncash','natcash') OR p_phone !~ '^[+]509[0-9]{8}$' THEN
    RAISE EXCEPTION 'Moyen ou numéro de retrait invalide.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_key, 0));

  SELECT * INTO x
  FROM public.buyer_wallet_withdrawals
  WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF x.user_id IS DISTINCT FROM p_user THEN
      RAISE EXCEPTION 'Clé de demande déjà utilisée.';
    END IF;
    IF x.amount_cents IS DISTINCT FROM p_amount_cents
       OR x.method IS DISTINCT FROM p_method
       OR x.phone IS DISTINCT FROM p_phone THEN
      RAISE EXCEPTION 'Cette clé correspond déjà à une autre demande de retrait.';
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true,
      'request_id', x.id, 'reference', x.id::text,
      'status', x.status, 'fee_cents', x.fee_cents,
      'provider_reference', x.provider_reference
    );
  END IF;

  v_account := public.wallet_account_for(p_user);
  SELECT * INTO v_account_row
  FROM public.wallet_accounts
  WHERE id = v_account
  FOR UPDATE;

  SELECT id INTO pending_id
  FROM public.buyer_wallet_withdrawals
  WHERE user_id = p_user AND status IN ('requested','processing')
  ORDER BY created_at DESC
  LIMIT 1;

  IF pending_id IS NOT NULL THEN
    RAISE EXCEPTION 'Une demande de retrait est déjà en cours. Attendez sa résolution avant d’en créer une autre.';
  END IF;

  -- Production rule: 5% VALEX service fee is added to the requested amount.
  v_fee := round(p_amount_cents * 500 / 10000.0)::bigint;
  v_total := p_amount_cents + v_fee;

  IF v_account_row.available_cents < v_total THEN
    RAISE EXCEPTION 'Solde disponible insuffisant pour le retrait et les frais de service de 5 %%.';
  END IF;

  PERFORM public.ledger_post(
    'buyer-wallet-withdraw-hold:' || p_key,
    'settlement',
    v_total,
    jsonb_build_array(
      jsonb_build_object('account_id', v_account, 'bucket', 'available', 'amount_cents', -v_total),
      jsonb_build_object('account_id', v_account, 'bucket', 'blocked', 'amount_cents', v_total)
    ),
    NULL, NULL,
    'Réservation temporaire d’un retrait VALEX · frais de service 5 % inclus',
    auth.uid()
  );

  SELECT available_cents, blocked_cents
    INTO v_new_available, v_new_blocked
  FROM public.wallet_accounts
  WHERE id = v_account;

  INSERT INTO public.buyer_wallet_withdrawals(
    user_id, idempotency_key, amount_cents, fee_cents, method, phone
  )
  VALUES (
    p_user, p_key, p_amount_cents, v_fee, p_method, p_phone
  )
  RETURNING * INTO x;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, status, purpose, reference_id, provider, memo
  )
  VALUES (
    p_user, 'buyer-withdrawal:' || p_key, 'withdrawal', v_total,
    v_new_available, 'pending', 'wallet_withdrawal', p_key, p_method,
    'Demande de retrait portefeuille VALEX · frais VALEX 5 % inclus · fonds réservés'
  );

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false,
    'request_id', x.id, 'reference', x.id::text, 'status', x.status,
    'amount_cents', p_amount_cents, 'fee_cents', v_fee,
    'total_debited_cents', v_total,
    'balance_cents', v_new_available,
    'blocked_cents', v_new_blocked
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)
  TO service_role;

CREATE OR REPLACE FUNCTION public.buyer_wallet_withdraw_apply_internal(
  p_id uuid,
  p_status text,
  p_provider_withdrawal_id text DEFAULT NULL,
  p_provider_reference text DEFAULT NULL,
  p_provider_status text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  w public.buyer_wallet_withdrawals%rowtype;
  v_account uuid;
  v_account_row public.wallet_accounts%rowtype;
  v_clearing uuid;
  v_revenue uuid;
  v_total bigint;
  v_lines jsonb;
  v_note text := left(trim(coalesce(p_note,'')),500);
  v_provider_id text := nullif(left(trim(coalesce(p_provider_withdrawal_id,'')),120),'');
  v_provider_ref text := nullif(left(trim(coalesce(p_provider_reference,'')),120),'');
  v_provider_state text := nullif(left(trim(coalesce(p_provider_status,'')),80),'');
  v_available bigint;
  v_blocked bigint;
  v_refunded bigint := 0;
  v_ledger_key text;
  v_ledger_id uuid;
BEGIN
  IF p_id IS NULL OR p_status NOT IN ('processing','paid','rejected','cancelled') THEN
    RAISE EXCEPTION 'Mise à jour de retrait invalide.';
  END IF;

  SELECT * INTO w
  FROM public.buyer_wallet_withdrawals
  WHERE id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande de retrait introuvable.';
  END IF;

  IF w.status IN ('paid','rejected','cancelled') THEN
    IF w.status = p_status THEN
      RETURN jsonb_build_object(
        'ok', true, 'duplicate', true, 'id', w.id, 'status', w.status,
        'provider_reference', w.provider_reference,
        'refunded_cents', CASE WHEN w.status IN ('rejected','cancelled') THEN w.amount_cents + w.fee_cents ELSE 0 END
      );
    END IF;
    RAISE EXCEPTION 'Cette demande de retrait est déjà clôturée.';
  END IF;

  v_account := public.wallet_account_for(w.user_id);
  SELECT * INTO v_account_row
  FROM public.wallet_accounts
  WHERE id = v_account
  FOR UPDATE;

  v_total := w.amount_cents + w.fee_cents;

  IF p_status = 'processing' THEN
    UPDATE public.buyer_wallet_withdrawals
    SET status = 'processing',
        provider_withdrawal_id = coalesce(v_provider_id, provider_withdrawal_id),
        provider_reference = coalesce(v_provider_ref, provider_reference),
        provider_status = coalesce(v_provider_state, provider_status),
        admin_note = coalesce(nullif(v_note,''), admin_note),
        updated_at = now()
    WHERE id = w.id;

    RETURN jsonb_build_object(
      'ok', true, 'duplicate', false, 'id', w.id, 'status', 'processing',
      'balance_cents', v_account_row.available_cents,
      'blocked_cents', v_account_row.blocked_cents,
      'provider_reference', coalesce(v_provider_ref,w.provider_reference)
    );
  END IF;

  IF p_status = 'paid' THEN
    IF coalesce(v_provider_id,w.provider_withdrawal_id) IS NULL
       AND coalesce(v_provider_ref,w.provider_reference) IS NULL THEN
      RAISE EXCEPTION 'Une référence du prestataire est obligatoire pour confirmer le paiement.';
    END IF;

    IF v_account_row.blocked_cents < v_total THEN
      RAISE EXCEPTION 'Les fonds réservés de ce retrait sont introuvables dans le solde bloqué.';
    END IF;

    v_clearing := public.platform_account('withdrawal_clearing');
    v_revenue := public.platform_account('valex_revenue');
    IF v_clearing IS NULL OR v_revenue IS NULL THEN
      RAISE EXCEPTION 'Comptes de règlement VALEX indisponibles.';
    END IF;

    IF w.fee_cents > 0 THEN
      v_lines := jsonb_build_array(
        jsonb_build_object('account_id', v_account, 'bucket', 'blocked', 'amount_cents', -v_total),
        jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', w.amount_cents),
        jsonb_build_object('account_id', v_revenue, 'bucket', 'available', 'amount_cents', w.fee_cents)
      );
    ELSE
      v_lines := jsonb_build_array(
        jsonb_build_object('account_id', v_account, 'bucket', 'blocked', 'amount_cents', -v_total),
        jsonb_build_object('account_id', v_clearing, 'bucket', 'available', 'amount_cents', w.amount_cents)
      );
    END IF;

    v_ledger_id := public.ledger_post(
      'buyer-wallet-withdraw-paid:' || w.id::text,
      'withdrawal',
      v_total,
      v_lines,
      NULL, NULL,
      'Retrait VALEX confirmé par le prestataire',
      auth.uid()
    );

    SELECT available_cents, blocked_cents
      INTO v_available, v_blocked
    FROM public.wallet_accounts
    WHERE id = v_account;

    UPDATE public.buyer_wallet_transactions
    SET status = 'posted', balance_after_cents = v_available,
        memo = coalesce(nullif(v_note,''),memo)
    WHERE idempotency_key = 'buyer-withdrawal:' || w.idempotency_key;

    UPDATE public.buyer_wallet_withdrawals
    SET status = 'paid',
        provider_withdrawal_id = coalesce(v_provider_id,provider_withdrawal_id),
        provider_reference = coalesce(v_provider_ref,provider_reference),
        provider_status = coalesce(v_provider_state,provider_status),
        admin_note = coalesce(nullif(v_note,''),admin_note),
        paid_at = now(),
        updated_at = now()
    WHERE id = w.id;

    RETURN jsonb_build_object(
      'ok', true, 'duplicate', false, 'id', w.id, 'status', 'paid',
      'balance_cents', v_available, 'blocked_cents', v_blocked,
      'refunded_cents', 0,
      'provider_reference', coalesce(v_provider_ref,w.provider_reference),
      'ledger_transaction_id', v_ledger_id
    );
  END IF;

  -- Rejected/cancelled withdrawals release the reservation; they never mint
  -- funds. The blocked-to-available movement is balanced in the same ledger.
  IF v_account_row.blocked_cents < v_total THEN
    RAISE EXCEPTION 'Les fonds réservés de ce retrait sont introuvables dans le solde bloqué.';
  END IF;

  v_ledger_id := public.ledger_post(
    'buyer-wallet-withdraw-release:' || w.id::text,
    'settlement',
    v_total,
    jsonb_build_array(
      jsonb_build_object('account_id', v_account, 'bucket', 'blocked', 'amount_cents', -v_total),
      jsonb_build_object('account_id', v_account, 'bucket', 'available', 'amount_cents', v_total)
    ),
    NULL, NULL,
    CASE WHEN p_status = 'cancelled'
      THEN 'Annulation du retrait VALEX · fonds restitués au disponible'
      ELSE 'Refus du retrait VALEX · fonds restitués au disponible'
    END,
    auth.uid()
  );

  SELECT available_cents, blocked_cents
    INTO v_available, v_blocked
  FROM public.wallet_accounts
  WHERE id = v_account;

  UPDATE public.buyer_wallet_transactions
  SET status = 'failed', balance_after_cents = v_available,
      memo = coalesce(nullif(v_note,''),memo)
  WHERE idempotency_key = 'buyer-withdrawal:' || w.idempotency_key;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, status, purpose, reference_id, provider, memo
  )
  VALUES (
    w.user_id, 'buyer-withdrawal-refund:' || w.id::text, 'refund', v_total,
    v_available, 'posted', 'wallet_withdrawal_refund', w.id::text, w.method,
    coalesce(nullif(v_note,''),'Restitution intégrale du retrait VALEX')
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  UPDATE public.buyer_wallet_withdrawals
  SET status = p_status,
      provider_withdrawal_id = coalesce(v_provider_id,provider_withdrawal_id),
      provider_reference = coalesce(v_provider_ref,provider_reference),
      provider_status = coalesce(v_provider_state,provider_status),
      admin_note = coalesce(nullif(v_note,''),admin_note),
      paid_at = NULL,
      updated_at = now()
  WHERE id = w.id;

  v_refunded := v_total;
  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'id', w.id, 'status', p_status,
    'refunded_cents', v_refunded,
    'balance_cents', v_available, 'blocked_cents', v_blocked,
    'provider_reference', coalesce(v_provider_ref,w.provider_reference),
    'ledger_transaction_id', v_ledger_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_withdraw_apply_internal(uuid,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.buyer_wallet_withdraw_settle(
  p_id uuid,
  p_status text,
  p_provider_withdrawal_id text DEFAULT NULL,
  p_provider_reference text DEFAULT NULL,
  p_provider_status text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
BEGIN
  IF p_status NOT IN ('processing','paid','rejected') THEN
    RAISE EXCEPTION 'Mise à jour de retrait invalide.';
  END IF;

  RETURN public.buyer_wallet_withdraw_apply_internal(
    p_id,p_status,p_provider_withdrawal_id,p_provider_reference,p_provider_status,p_note
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_qg_buyer_withdrawal_decide(
  p_id uuid,
  p_status text,
  p_ref text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  next_status text := lower(trim(coalesce(p_status,'')));
  note_text text := left(trim(coalesce(p_note,'')),500);
  reference_text text := nullif(left(trim(coalesce(p_ref,'')),120),'');
  result jsonb;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.' USING errcode='42501';
  END IF;

  IF next_status NOT IN ('processing','paid','rejected','cancelled') THEN
    RAISE EXCEPTION 'Statut de retrait acheteur invalide.';
  END IF;
  IF next_status = 'paid' AND reference_text IS NULL THEN
    RAISE EXCEPTION 'La référence de paiement est obligatoire pour confirmer un retrait payé.';
  END IF;
  IF next_status IN ('rejected','cancelled') AND length(note_text) < 5 THEN
    RAISE EXCEPTION 'Une justification est obligatoire pour refuser ou annuler ce retrait.';
  END IF;

  result := public.buyer_wallet_withdraw_apply_internal(
    p_id,next_status,NULL,reference_text,NULL,note_text
  );

  IF coalesce((result->>'duplicate')::boolean,false) IS NOT TRUE THEN
    INSERT INTO public.admin_logs(admin_id,action,target_type,target_id,details)
    VALUES (
      auth.uid(),
      'buyer_wallet_withdrawal_' || next_status,
      'buyer_wallet_withdrawal',
      p_id,
      jsonb_build_object(
        'status',next_status,
        'ref',reference_text,
        'note',nullif(note_text,''),
        'refunded_cents',coalesce((result->>'refunded_cents')::bigint,0)
      )
    );
  END IF;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_buyer_withdrawal_decide(uuid,text,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_buyer_withdrawal_decide(uuid,text,text,text)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';


-- QG reports role slices from the same unified user ledger.
CREATE OR REPLACE FUNCTION public.admin_qg_snapshot(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  d integer := least(greatest(coalesce(p_days,30),7),180);
  v jsonb;
begin
  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG avec double vérification.' using errcode='42501';
  end if;

  select jsonb_build_object(
    'generated_at', now(),
    'window_days', d,
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'buyers', (select count(*) from public.profiles where role::text='buyer'),
      'sellers', (select count(*) from public.profiles where role::text='seller'),
      'staff', (select count(*) from public.profiles where role::text in ('admin','owner','developer','moderator','secretary')),
      'blocked', (select count(*) from public.profiles where is_blocked),
      'verified', (select count(*) from public.profiles where is_verified),
      'new_7d', (select count(*) from public.profiles where created_at >= now()-interval '7 days')
    ),
    'shops', jsonb_build_object(
      'total', (select count(*) from public.shops),
      'pending', (select count(*) from public.shops where status::text='pending'),
      'approved', (select count(*) from public.shops where status::text='approved'),
      'rejected', (select count(*) from public.shops where status::text='rejected'),
      'inactive', (select count(*) from public.shops where not is_active),
      'verified', (select count(*) from public.shops where is_verified),
      'demo', (select count(*) from public.shops where is_demo)
    ),
    'products', jsonb_build_object(
      'total', (select count(*) from public.products),
      'published', (select count(*) from public.products where status::text='published' and not is_demo),
      'draft', (select count(*) from public.products where status::text='draft' and not is_demo),
      'suspended', (select count(*) from public.products where status::text='suspended' and not is_demo),
      'demo', (select count(*) from public.products where is_demo),
      'views', (select coalesce(sum(views),0) from public.products where not is_demo)
    ),
    'orders', jsonb_build_object(
      'total', (select count(*) from public.orders),
      'pending', (select count(*) from public.orders where status::text in ('pending','confirmed')),
      'shipped', (select count(*) from public.orders where status::text='shipped'),
      'delivered', (select count(*) from public.orders where status::text='delivered'),
      'cancelled', (select count(*) from public.orders where status::text='cancelled'),
      'gross_cents', (select coalesce(sum(total_cents),0) from public.orders where status::text<>'cancelled'),
      'last_30d_cents', (select coalesce(sum(total_cents),0) from public.orders where created_at>=now()-interval '30 days' and status::text<>'cancelled'),
      'refund_due', (select count(*) from public.orders where refund_due is true),
      'refund_due_cents', (select coalesce(sum(greatest(coalesce(delivery_fee_cents,0)-coalesce(refunded_delivery_cents,0),0)),0) from public.orders where refund_due is true)
    ),
    'payments', jsonb_build_object(
      'total', (select count(*) from public.payments),
      'paid', (select count(*) from public.payments where status::text in ('paid','completed','success','succeeded')),
      'payout_due', (select count(*) from public.payments where payout_status='due'),
      'payout_due_htg', (select coalesce(sum(net_htg),0) from public.payments where payout_status='due'),
      'by_provider', (select coalesce(jsonb_agg(to_jsonb(x) order by x.provider,x.status),'[]'::jsonb)
        from (select provider,status,count(*) as count,coalesce(sum(amount_htg),0) as amount_htg
              from public.payments group by provider,status) x)
    ),
    'wallets', (select jsonb_build_object(
      'accounts',count(*),
      'available_cents',coalesce(sum(wa.available_cents),0),
      'blocked_cents',coalesce(sum(wa.blocked_cents),0),
      'total_cents',coalesce(sum(wa.available_cents + wa.blocked_cents),0)
    ) from public.wallet_accounts wa where wa.user_id is not null),
    'seller_wallets', (select coalesce(jsonb_agg(to_jsonb(x) order by x.currency),'[]'::jsonb)
      from (select wa.currency,count(*) as accounts,
                   coalesce(sum(wa.available_cents),0) as available_cents,
                   coalesce(sum(wa.blocked_cents),0) as blocked_cents,
                   coalesce(sum(wa.available_cents + wa.blocked_cents),0) as total_cents
            from public.wallet_accounts wa
            join public.profiles p on p.id=wa.user_id
            where p.role::text='seller'
            group by wa.currency) x),
    'buyer_wallets', jsonb_build_object(
      'unified', true,
      'accounts', (select count(*) from public.wallet_accounts wa
        join public.profiles p on p.id=wa.user_id where p.role::text='buyer'),
      'by_currency', (select coalesce(jsonb_agg(to_jsonb(x) order by x.currency),'[]'::jsonb)
        from (select wa.currency,count(*) as accounts,
                     coalesce(sum(wa.available_cents),0) as balance_cents,
                     coalesce(sum(wa.available_cents),0) as available_cents,
                     coalesce(sum(wa.blocked_cents),0) as blocked_cents,
                     coalesce(sum(wa.available_cents + wa.blocked_cents),0) as total_cents
              from public.wallet_accounts wa
              join public.profiles p on p.id=wa.user_id
              where p.role::text='buyer'
              group by wa.currency) x),
      'topups', (select coalesce(jsonb_agg(to_jsonb(x) order by x.status,x.environment),'[]'::jsonb)
        from (select status,environment,method,count(*) as count,
                     coalesce(sum(amount_cents),0) as amount_cents,
                     coalesce(sum(fee_cents),0) as fee_cents
              from public.buyer_wallet_topups group by status,environment,method) x),
      'transfers', jsonb_build_object(
        'count',(select count(*) from public.buyer_wallet_transfers),
        'gross_cents',(select coalesce(sum(gross_cents),0) from public.buyer_wallet_transfers where status='completed'),
        'fees_cents',(select coalesce(sum(fee_cents),0) from public.buyer_wallet_transfers where status='completed')
      )
    ),
    'withdrawals', jsonb_build_object(
      'seller_pending_count', (select count(*) from public.withdrawal_requests where status in ('requested','pending','review','approved','processing')),
      'seller_pending_cents', (select coalesce(sum(amount_cents),0) from public.withdrawal_requests where status in ('requested','pending','review','approved','processing')),
      'buyer_pending_count', (select count(*) from public.buyer_wallet_withdrawals where status in ('requested','processing')),
      'buyer_pending_cents', (select coalesce(sum(amount_cents+fee_cents),0) from public.buyer_wallet_withdrawals where status in ('requested','processing'))
    ),
    'disputes', jsonb_build_object(
      'total',(select count(*) from public.disputes),
      'open',(select count(*) from public.disputes where status in ('open','under_review'))
    ),
    'reports', jsonb_build_object(
      'total',(select count(*) from public.reports),
      'open',(select count(*) from public.reports where status::text='open')
    ),
    'support', jsonb_build_object(
      'total',(select count(*) from public.support_tickets),
      'open',(select count(*) from public.support_tickets where status in ('open','in_progress')),
      'urgent',(select count(*) from public.support_tickets where priority in ('urgent','high') and status in ('open','in_progress'))
    ),
    'ads', jsonb_build_object(
      'total',(select count(*) from public.ad_campaigns),
      'pending_review',(select count(*) from public.ad_campaigns where moderation_status in ('pending','submitted','under_review')),
      'active',(select count(*) from public.ad_campaigns where status='active')
    ),
    'pro', jsonb_build_object(
      'active_subscriptions',(select count(*) from public.pro_subscriptions where status='active' and expires_at>now()),
      'pending_shop_or_user',(select count(*) from public.pro_requests where status='pending'),
      'pending_plans',(select count(*) from public.pro_plan_requests where status='pending')
    ),
    'influencers', jsonb_build_object(
      'applications',(select count(*) from public.influencer_applications),
      'applications_pending',(select count(*) from public.influencer_applications where status in ('submitted','under_review')),
      'challenges',(select count(*) from public.influencer_challenges),
      'challenges_live',(select count(*) from public.influencer_challenges where status in ('published','active','open')),
      'participations',(select count(*) from public.challenge_participations),
      'commissions_unpaid_cents',(select coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)),0)
        from public.influencer_commissions where status not in ('paid','reversed'))
    ),
    'partners', jsonb_build_object(
      'agreements_active',(select count(*) from public.seller_partner_agreements where status='active'),
      'agreements_total',(select count(*) from public.seller_partner_agreements),
      'debts_outstanding_cents',(select coalesce(sum(outstanding_cents),0) from public.seller_partner_commission_debts where outstanding_cents>0)
    ),
    'referrals', jsonb_build_object(
      'attributions',(select count(*) from public.referral_attributions),
      'commissions_pending_cents',(select coalesce(sum(amount_cents-reversed_cents-offset_cents),0) from public.referral_commissions where status='pending'),
      'debts_cents',(select coalesce(sum(outstanding_cents),0) from public.referral_debts where outstanding_cents>0)
    ),
    'risk', jsonb_build_object(
      'security_events_30d',(select count(*) from public.security_events where created_at>=now()-interval '30 days'),
      'client_errors_30d',(select count(*) from public.client_errors where created_at>=now()-interval '30 days'),
      'open_alerts',(select count(*) from public.monitor_alerts where status not in ('resolved','closed')),
      'failed_payment_events',(select count(*) from public.payment_events where status not in ('processed','success','ok')),
      'failed_notifications',(select count(*) from public.notification_outbox where status in ('failed','error'))
    ),
    'ai', jsonb_build_object(
      'requests_30d',(select count(*) from public.ai_log where created_at>=now()-interval '30 days'),
      'failed_30d',(select count(*) from public.ai_log where created_at>=now()-interval '30 days' and ok is false),
      'guard_events_30d',(select count(*) from public.ai_guard_events where created_at>=now()-interval '30 days')
    ),
    'admin', jsonb_build_object(
      'actions_total',(select count(*) from public.admin_logs),
      'last_action',(select max(created_at) from public.admin_logs)
    )
  ) into v;

  return v;
end;
$function$

