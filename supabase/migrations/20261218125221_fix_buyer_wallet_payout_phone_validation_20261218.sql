-- This version was applied to production as migration 20261218125221.
-- Keep the stored +509XXXXXXXX destination valid in both its profile table and payout rows.
BEGIN;

ALTER TABLE public.buyer_wallet_payout_methods
  DROP CONSTRAINT IF EXISTS buyer_wallet_payout_methods_phone_check;
ALTER TABLE public.buyer_wallet_payout_methods
  ADD CONSTRAINT buyer_wallet_payout_methods_phone_check
  CHECK (
    length(phone) = 12
    AND left(phone, 4) = '+509'
    AND substring(phone from 5) ~ '^[0-9]{8}$'
  );

ALTER TABLE public.buyer_wallet_withdrawals
  DROP CONSTRAINT IF EXISTS buyer_wallet_withdrawals_phone_check;
ALTER TABLE public.buyer_wallet_withdrawals
  ADD CONSTRAINT buyer_wallet_withdrawals_phone_check
  CHECK (
    length(phone) = 12
    AND left(phone, 4) = '+509'
    AND substring(phone from 5) ~ '^[0-9]{8}$'
  );

CREATE OR REPLACE FUNCTION public.buyer_wallet_payout_set(p_method text, p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  p public.buyer_wallet_payout_methods%rowtype;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous.';
  END IF;

  IF p_method NOT IN ('moncash', 'natcash')
     OR p_phone IS NULL
     OR length(p_phone) <> 12
     OR left(p_phone, 4) <> '+509'
     OR substring(p_phone from 5) !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'Moyen ou numéro invalide.';
  END IF;

  INSERT INTO public.buyer_wallet_payout_methods(user_id, method, phone)
  VALUES (me, p_method, p_phone)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO p
  FROM public.buyer_wallet_payout_methods
  WHERE user_id = me;

  IF p.method IS DISTINCT FROM p_method OR p.phone IS DISTINCT FROM p_phone THEN
    RAISE EXCEPTION 'Un numéro de retrait est déjà enregistré pour ce compte. Contactez le support pour une modification sécurisée.';
  END IF;

  RETURN jsonb_build_object(
    'configured', true,
    'method', p.method,
    'phone_masked', '+509 ••••' || right(p.phone, 4),
    'created_at', p.created_at
  );
END;
$function$;

COMMIT;
