-- VAlex: frais de portefeuille à 5 % selon les règles approuvées.
-- Recharges acheteur déjà à 5 %; cette migration corrige transferts et retraits.
-- Les achats Pro et les ventes marketplace ne reçoivent PAS cette retenue.
-- Kobara reste un frais fournisseur distinct.

CREATE OR REPLACE FUNCTION public.fee_quote(
  p_operation text,
  p_base_cents bigint,
  p_online boolean DEFAULT false,
  p_commercial boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_base bigint := greatest(coalesce(p_base_cents, 0), 0);
  v_global boolean;
  v_commercial boolean;
  v_valex_bps int := 0;
  v_kobara_bps int := 0;
  v_global_bps int := 0;
  v_commercial_bps int := 0;
  v_valex bigint := 0;
  v_kobara bigint := 0;
  v_global_amt bigint := 0;
  v_commercial_amt bigint := 0;
  v_margin bigint := 0;
  v_total bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  r record;
BEGIN
  IF p_operation NOT IN ('sale','deposit','withdrawal','payout','reward','refund') THEN
    RAISE EXCEPTION 'Operation financiere inconnue.';
  END IF;

  FOR r IN
    SELECT * FROM public.fee_config
    WHERE active
      AND p_operation = ANY (applies_to)
      AND (provider IS NULL OR p_online)
    ORDER BY priority
  LOOP
    IF r.code = 'valex_commission' THEN
      v_valex_bps := v_valex_bps + r.rate_bps;
    ELSIF r.code = 'kobara' THEN
      v_kobara_bps := v_kobara_bps + r.rate_bps;
    ELSIF r.code = 'global_total' THEN
      v_global := true;
      v_global_bps := r.rate_bps;
    ELSIF r.code = 'commercial_commission' AND p_commercial THEN
      v_commercial := true;
      v_commercial_bps := r.rate_bps;
    END IF;
  END LOOP;

  -- Les retraits vendeur ont une retenue VAlex de 5 %.
  -- Cette règle ne change ni les ventes, ni les abonnements Pro, ni les crédits IA.
  IF p_operation = 'withdrawal' THEN
    v_valex_bps := 500;
  END IF;

  IF v_global THEN
    v_global_amt := round(v_base::numeric * v_global_bps / 10000)::bigint;
    v_valex := round(v_base::numeric * v_valex_bps / 10000)::bigint;
    v_kobara := CASE WHEN p_online
      THEN round(v_base::numeric * v_kobara_bps / 10000)::bigint
      ELSE 0 END;
    v_margin := greatest(v_global_amt - v_valex - v_kobara, 0);
    v_total := v_global_amt;
  ELSE
    v_valex := round(v_base::numeric * v_valex_bps / 10000)::bigint;
    v_kobara := CASE WHEN p_online
      THEN round(v_base::numeric * v_kobara_bps / 10000)::bigint
      ELSE 0 END;
    v_commercial_amt := CASE WHEN v_commercial
      THEN round(v_base::numeric * v_commercial_bps / 10000)::bigint
      ELSE 0 END;
    v_total := v_valex + v_kobara + v_commercial_amt;
  END IF;

  IF v_valex > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'valex_commission', 'label', 'Commission VAlex',
      'rate_bps', v_valex_bps, 'amount_cents', v_valex,
      'payer', 'seller', 'account', 'valex_revenue'));
  END IF;
  IF v_kobara > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'kobara', 'label', 'Frais Kobara',
      'rate_bps', v_kobara_bps, 'amount_cents', v_kobara,
      'payer', 'seller', 'account', 'kobara_payable'));
  END IF;
  IF v_margin > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'global_margin', 'label', 'Marge VAlex',
      'rate_bps', v_global_bps - v_valex_bps - CASE WHEN p_online THEN v_kobara_bps ELSE 0 END,
      'amount_cents', v_margin, 'payer', 'seller', 'account', 'valex_revenue'));
  END IF;
  IF v_commercial_amt > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'commercial_commission', 'label', 'Commission commerciale',
      'rate_bps', v_commercial_bps, 'amount_cents', v_commercial_amt,
      'payer', 'seller', 'account', 'valex_revenue'));
  END IF;

  RETURN jsonb_build_object(
    'operation', p_operation,
    'base_cents', v_base,
    'online', p_online,
    'global_active', coalesce(v_global, false),
    'commercial_active', coalesce(v_commercial, false),
    'total_fee_cents', v_total,
    'net_cents', greatest(v_base - v_total, 0),
    'lines', v_lines
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.buyer_wallet_internal_transfer(
  p_sender uuid,
  p_recipient_username text,
  p_gross_cents bigint,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  sender uuid := auth.uid();
  recipient uuid;
  uname text;
  fee bigint;
  net bigint;
  sb bigint;
  rb bigint;
  tid uuid;
  existing public.buyer_wallet_transfers%rowtype;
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
    WHERE id = sender AND coalesce(is_blocked, false) = true
  ) THEN
    RAISE EXCEPTION 'Ce compte ne peut pas effectuer de transfert.';
  END IF;

  SELECT id, username INTO recipient, uname
  FROM public.profiles
  WHERE lower(username) = lower(trim(p_recipient_username))
    AND coalesce(is_blocked, false) = false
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
      'ok', true, 'duplicate', true, 'transfer_id', existing.id,
      'gross_cents', existing.gross_cents, 'fee_cents', existing.fee_cents,
      'net_cents', existing.net_cents
    );
  END IF;

  -- Transfert interne: retenue VAlex de 5 %, sans frais Kobara.
  fee := round(p_gross_cents * 500 / 10000.0)::bigint;
  net := p_gross_cents - fee;
  IF net <= 0 THEN RAISE EXCEPTION 'Montant net invalide.'; END IF;

  INSERT INTO public.buyer_wallets(user_id)
  VALUES (sender), (recipient)
  ON CONFLICT (user_id) DO NOTHING;
  PERFORM 1
  FROM public.buyer_wallets
  WHERE user_id IN (sender, recipient)
  ORDER BY user_id
  FOR UPDATE;
  SELECT balance_cents INTO sb FROM public.buyer_wallets WHERE user_id = sender;
  SELECT balance_cents INTO rb FROM public.buyer_wallets WHERE user_id = recipient;
  IF sb < p_gross_cents THEN
    RAISE EXCEPTION 'Solde insuffisant pour le transfert et la commission VAlex.';
  END IF;

  UPDATE public.buyer_wallets
  SET balance_cents = balance_cents - p_gross_cents, updated_at = now()
  WHERE user_id = sender;
  UPDATE public.buyer_wallets
  SET balance_cents = balance_cents + net, updated_at = now()
  WHERE user_id = recipient;

  INSERT INTO public.buyer_wallet_transfers(
    idempotency_key, sender_id, recipient_id, gross_cents, fee_cents, net_cents
  ) VALUES (p_idempotency_key, sender, recipient, p_gross_cents, fee, net)
  RETURNING id INTO tid;
  INSERT INTO public.valex_internal_transfer_fees(transfer_id, fee_cents)
  VALUES (tid, fee);

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, purpose, reference_id, memo
  ) VALUES
    (sender, 'wallet-transfer-out:' || tid::text, 'transfer_sent',
     p_gross_cents, sb - p_gross_cents, 'internal_transfer', tid::text,
     'Transfert interne VAlex · commission 5 % retenue'),
    (recipient, 'wallet-transfer-in:' || tid::text, 'transfer_received',
     net, rb + net, 'internal_transfer', tid::text,
     'Transfert reçu via VAlex · montant net');

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'transfer_id', tid,
    'gross_cents', p_gross_cents, 'fee_cents', fee, 'net_cents', net
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text)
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
SET search_path = public, pg_temp
AS $function$
DECLARE
  w public.buyer_wallets%rowtype;
  x public.buyer_wallet_withdrawals%rowtype;
  v_fee bigint;
  total bigint;
  newbal bigint;
BEGIN
  IF p_user IS NULL OR p_key IS NULL OR length(trim(p_key)) < 8 THEN
    RAISE EXCEPTION 'Identifiant de demande invalide';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents < 50000 OR p_amount_cents > 100000000 THEN
    RAISE EXCEPTION 'Montant de retrait invalide';
  END IF;
  IF p_method NOT IN ('moncash','natcash') OR p_phone !~ '^[+]509[0-9]{8}$' THEN
    RAISE EXCEPTION 'Moyen ou numéro de retrait invalide';
  END IF;

  -- p_fee_cents is kept for RPC signature compatibility. The server always
  -- computes the 5 percent fee and never trusts a caller-supplied fee amount.
  v_fee := round(p_amount_cents::numeric * 500 / 10000)::bigint;
  total := p_amount_cents + v_fee;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_key, 0));
  SELECT * INTO x FROM public.buyer_wallet_withdrawals WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF x.user_id IS DISTINCT FROM p_user
       OR x.amount_cents IS DISTINCT FROM p_amount_cents
       OR x.fee_cents IS DISTINCT FROM v_fee
       OR x.method IS DISTINCT FROM p_method
       OR x.phone IS DISTINCT FROM p_phone THEN
      RAISE EXCEPTION 'Cette référence est déjà associée à un autre retrait.';
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'request_id', x.id,
      'reference', x.id::text, 'status', x.status,
      'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents,
      'net_cents', x.amount_cents,
      'total_debit_cents', x.amount_cents + x.fee_cents
    );
  END IF;

  INSERT INTO public.buyer_wallets(user_id)
  VALUES (p_user) ON CONFLICT(user_id) DO NOTHING;
  SELECT * INTO w FROM public.buyer_wallets WHERE user_id = p_user FOR UPDATE;

  IF w.balance_cents < total THEN
    RAISE EXCEPTION 'Solde acheteur insuffisant pour le retrait et ses frais de cinq pour cent.';
  END IF;
  newbal := w.balance_cents - total;
  UPDATE public.buyer_wallets
  SET balance_cents = newbal, updated_at = now()
  WHERE user_id = p_user;

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, purpose, reference_id, provider, memo
  ) VALUES (
    p_user, 'buyer-withdrawal:' || p_key, 'withdrawal', total, newbal,
    'wallet_withdrawal', p_key, p_method,
    'Retrait portefeuille acheteur · frais VAlex 5 % ajoutés au montant envoyé'
  );

  INSERT INTO public.buyer_wallet_withdrawals(
    user_id, idempotency_key, amount_cents, fee_cents, method, phone
  ) VALUES (
    p_user, p_key, p_amount_cents, v_fee, p_method, p_phone
  ) RETURNING * INTO x;

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'request_id', x.id,
    'reference', x.id::text, 'status', x.status,
    'amount_cents', x.amount_cents, 'fee_cents', x.fee_cents,
    'net_cents', x.amount_cents, 'total_debit_cents', total,
    'balance_cents', newbal
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.buyer_wallet_withdraw_create(uuid, text, bigint, text, text, bigint)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_withdraw_create(uuid, text, bigint, text, text, bigint)
TO service_role;

NOTIFY pgrst, 'reload schema';
