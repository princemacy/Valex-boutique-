BEGIN;

-- The user-facing VAlex identifier is rendered as +(487) followed by the
-- account number, while the database stores the identifier and number apart.
-- Transfers accept both the seven-digit account number and the full display form.

CREATE UNIQUE INDEX IF NOT EXISTS profiles_valex_identity_number_unique_idx
  ON public.profiles (id, valex_identifier, valex_number);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.buyer_wallet_identities'::regclass
      AND conname = 'buyer_wallet_identities_profile_identity_fk'
  ) THEN
    ALTER TABLE public.buyer_wallet_identities
      ADD CONSTRAINT buyer_wallet_identities_profile_identity_fk
      FOREIGN KEY (user_id, valex_identifier, valex_number)
      REFERENCES public.profiles (id, valex_identifier, valex_number)
      ON UPDATE RESTRICT
      ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.buyer_wallet_internal_transfer(
  p_sender uuid,
  p_recipient_username text,
  p_gross_cents bigint,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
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
  recipient_key text := trim(coalesce(p_recipient_username, ''));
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
    WHERE id = sender AND coalesce(is_blocked, false) = true
  ) THEN
    RAISE EXCEPTION 'Ce compte ne peut pas effectuer de transfert.';
  END IF;

  -- Accept either "1234567" or the exact displayed value "+(487) 1234567".
  IF recipient_key ~ '^[+][(]487[)][[:space:]]*[1-9][0-9]{6}$' THEN
    account_number_key := regexp_replace(
      recipient_key,
      '^[+][(]487[)][[:space:]]*',
      ''
    );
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
    AND coalesce(is_blocked, false) = false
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

  -- Preserve the current production transfer fee and settlement rules.
  fee := round(p_gross_cents * 500 / 10000.0)::bigint;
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
      'Transfert interne VAlex · commission 5 % retenue'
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

REVOKE ALL ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_wallet_internal_transfer(uuid, text, bigint, text)
  TO service_role;

COMMIT;
