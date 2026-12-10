-- Scope idempotency keys to the sender so users cannot read or collide with
-- another account's transfer by supplying the same client-generated key.
ALTER TABLE public.buyer_wallet_transfers
  DROP CONSTRAINT IF EXISTS buyer_wallet_transfers_idempotency_key_key;
ALTER TABLE public.buyer_wallet_transfers
  ADD CONSTRAINT buyer_wallet_transfers_sender_idempotency_key_key
  UNIQUE (sender_id, idempotency_key);

-- Buyer-to-buyer wallet transfers are internal VAlex movements and do not
-- incur Kobara's 3.90% gateway fee. Charge only VAlex's 0.50% internal fee.
-- The 4.40% combined fee applies only to payments that actually pass through
-- Kobara (3.90% gateway + 0.50% VAlex).
CREATE OR REPLACE FUNCTION public.buyer_wallet_internal_transfer(
  p_sender uuid,
  p_recipient_username text,
  p_gross_cents bigint,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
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
      'ok', true,
      'duplicate', true,
      'transfer_id', existing.id,
      'gross_cents', existing.gross_cents,
      'fee_cents', existing.fee_cents,
      'net_cents', existing.net_cents
    );
  END IF;

  -- Internal transfer: VAlex fee only. Kobara is not involved.
  fee := round(p_gross_cents * 50 / 10000.0)::bigint;
  net := p_gross_cents - fee;

  IF net <= 0 THEN
    RAISE EXCEPTION 'Montant net invalide.';
  END IF;

  INSERT INTO public.buyer_wallets(user_id)
  VALUES (sender), (recipient)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM 1
  FROM public.buyer_wallets
  WHERE user_id IN (sender, recipient)
  ORDER BY user_id
  FOR UPDATE;

  SELECT balance_cents INTO sb
  FROM public.buyer_wallets
  WHERE user_id = sender;

  SELECT balance_cents INTO rb
  FROM public.buyer_wallets
  WHERE user_id = recipient;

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
  )
  VALUES (p_idempotency_key, sender, recipient, p_gross_cents, fee, net)
  RETURNING id INTO tid;

  INSERT INTO public.valex_internal_transfer_fees(transfer_id, fee_cents)
  VALUES (tid, fee);

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, purpose, reference_id, memo
  )
  VALUES
    (
      sender, 'wallet-transfer-out:' || tid::text, 'transfer_sent',
      p_gross_cents, sb - p_gross_cents, 'internal_transfer', tid::text,
      'Transfert interne VAlex · commission 0,5 % retenue'
    ),
    (
      recipient, 'wallet-transfer-in:' || tid::text, 'transfer_received',
      net, rb + net, 'internal_transfer', tid::text,
      'Transfert reçu via VAlex · montant net'
    );

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'transfer_id', tid,
    'gross_cents', p_gross_cents,
    'fee_cents', fee,
    'net_cents', net
  );
END;
$function$;


-- CREATE OR REPLACE preserves prior grants, but declare the intended API explicitly.
REVOKE ALL ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text) TO authenticated, service_role;
