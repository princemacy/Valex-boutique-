BEGIN;

-- Identifiant public VAlex : +487 suivi de 7 chiffres.
-- La séquence garantit l'unicité même lorsque plusieurs comptes sont créés simultanément.
CREATE SEQUENCE IF NOT EXISTS public.valex_account_number_seq
  AS bigint
  INCREMENT BY 1
  MINVALUE 1
  MAXVALUE 9999999
  START WITH 1
  CACHE 1
  NO CYCLE;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS valex_number text;

-- L'ancien format de 10 chiffres ne convient plus au préfixe +487.
ALTER TABLE public.buyer_wallet_identities
  DROP CONSTRAINT IF EXISTS buyer_wallet_identities_valex_number_check;

CREATE OR REPLACE FUNCTION public.next_valex_account_number()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_number bigint;
BEGIN
  v_number := nextval('public.valex_account_number_seq'::regclass);
  IF v_number < 1 OR v_number > 9999999 THEN
    RAISE EXCEPTION 'La capacité des numéros VAlex +487 est épuisée.';
  END IF;
  RETURN '+487' || lpad(v_number::text, 7, '0');
END;
$function$;

REVOKE ALL ON FUNCTION public.next_valex_account_number() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.valex_account_number_seq FROM PUBLIC, anon, authenticated, service_role;

-- Attribution des numéros manquants aux comptes déjà existants.
DO $backfill$
DECLARE
  profile_row record;
BEGIN
  FOR profile_row IN
    SELECT id
    FROM public.profiles
    WHERE valex_number IS NULL
    ORDER BY created_at, id
  LOOP
    UPDATE public.profiles
    SET valex_number = public.next_valex_account_number()
    WHERE id = profile_row.id;
  END LOOP;
END;
$backfill$;

ALTER TABLE public.profiles
  ALTER COLUMN valex_number SET NOT NULL;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_valex_number_format_check
  CHECK (valex_number ~ '^\+487[0-9]{7}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_valex_number_key
  ON public.profiles (valex_number);

-- Le numéro est généré par le serveur à l'insertion et ne peut jamais être modifié.
CREATE OR REPLACE FUNCTION public.profiles_assign_valex_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.valex_number := public.next_valex_account_number();
    RETURN NEW;
  END IF;

  IF NEW.valex_number IS DISTINCT FROM OLD.valex_number THEN
    RAISE EXCEPTION 'Le numéro VAlex est permanent et ne peut pas être modifié.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_assign_valex_number() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_assign_valex_number_before_insert ON public.profiles;
CREATE TRIGGER profiles_assign_valex_number_before_insert
BEFORE INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_assign_valex_number();

DROP TRIGGER IF EXISTS profiles_keep_valex_number_immutable ON public.profiles;
CREATE TRIGGER profiles_keep_valex_number_immutable
BEFORE UPDATE OF valex_number ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_assign_valex_number();

-- Conservation de la table historique d'identité pour les intégrations qui l'utilisent encore.
INSERT INTO public.buyer_wallet_identities (user_id, valex_number)
SELECT id, valex_number
FROM public.profiles
ON CONFLICT (user_id) DO UPDATE
SET valex_number = EXCLUDED.valex_number;

ALTER TABLE public.buyer_wallet_identities
  ALTER COLUMN valex_number SET NOT NULL;

ALTER TABLE public.buyer_wallet_identities
  ADD CONSTRAINT buyer_wallet_identities_valex_number_check
  CHECK (valex_number ~ '^\+487[0-9]{7}$');

CREATE OR REPLACE FUNCTION public.profiles_sync_buyer_wallet_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  INSERT INTO public.buyer_wallet_identities (user_id, valex_number)
  VALUES (NEW.id, NEW.valex_number)
  ON CONFLICT (user_id) DO UPDATE
  SET valex_number = EXCLUDED.valex_number;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_sync_buyer_wallet_identity() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_sync_buyer_wallet_identity_after_insert ON public.profiles;
CREATE TRIGGER profiles_sync_buyer_wallet_identity_after_insert
AFTER INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_sync_buyer_wallet_identity();

-- RPC privée : l'utilisateur ne reçoit que son propre numéro et son rôle.
CREATE OR REPLACE FUNCTION public.my_buyer_wallet_identity()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  current_number text;
  current_role text;
  profile_created_at timestamptz;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour consulter votre identité VAlex.';
  END IF;

  SELECT valex_number, role::text, created_at
  INTO current_number, current_role, profile_created_at
  FROM public.profiles
  WHERE id = me;

  IF current_number IS NULL THEN
    RAISE EXCEPTION 'Le profil VAlex de ce compte est introuvable.';
  END IF;

  RETURN jsonb_build_object(
    'configured', true,
    'valex_number', current_number,
    'account_type', 'valex_account',
    'role', current_role,
    'created_at', profile_created_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.my_buyer_wallet_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_buyer_wallet_identity() TO authenticated, service_role;

-- Le destinataire d'un transfert peut être identifié par son numéro VAlex ou son nom d'utilisateur.
-- Toutes les autres règles de sécurité, d'idempotence et de comptabilité sont conservées.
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
  recipient_key text := trim(coalesce(p_recipient_username, ''));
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

  SELECT id, username
  INTO recipient, uname
  FROM public.profiles
  WHERE (
    valex_number = recipient_key
    OR lower(username) = lower(regexp_replace(recipient_key, '^@', ''))
  )
    AND coalesce(is_blocked, false) = false
  ORDER BY CASE WHEN valex_number = recipient_key THEN 0 ELSE 1 END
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

  -- Commission VAlex confirmée par la fonction de production : 5 %.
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

COMMIT;