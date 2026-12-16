CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle(
  p_topup_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_reference text,
  p_method text,
  p_amount_cents bigint,
  p_provider text DEFAULT 'kobara'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  t public.buyer_wallet_topups%rowtype;
BEGIN
  IF p_provider <> 'kobara' OR p_event_id IS NULL OR length(trim(p_event_id)) < 4 THEN
    RAISE EXCEPTION 'Événement de paiement invalide.';
  END IF;
  SELECT * INTO t FROM public.buyer_wallet_topups WHERE id = p_topup_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rechargement acheteur inconnu.'; END IF;
  IF t.environment <> p_environment OR t.method <> p_method OR
     (t.provider_payment_id IS NOT NULL AND t.provider_payment_id <> p_payment_id) THEN
    RAISE EXCEPTION 'Le webhook ne correspond pas à la session.';
  END IF;
  IF t.status = 'paid' THEN RETURN 'duplicate_paid'; END IF;

  -- A local 10-minute timeout is a provisional failure. A later signed success
  -- can settle it only when a payment ID exists and no provider event was stored.
  IF t.status = 'failed' AND t.provider_event_id IS NULL
     AND t.provider_payment_id IS NOT NULL AND p_event_type = 'payment.succeeded' THEN
    NULL;
  ELSIF t.status NOT IN ('created', 'pending', 'review') THEN
    RETURN t.status;
  END IF;

  IF p_event_type = 'payment.failed' THEN
    UPDATE public.buyer_wallet_topups SET status = 'failed', provider_event_id = p_event_id WHERE id = t.id;
    RETURN 'failed';
  END IF;
  IF p_event_type = 'payment.expired' THEN
    UPDATE public.buyer_wallet_topups SET status = 'expired', provider_event_id = p_event_id WHERE id = t.id;
    RETURN 'expired';
  END IF;
  IF p_event_type <> 'payment.succeeded' OR p_amount_cents <> t.charge_amount_cents THEN
    RAISE EXCEPTION 'Événement ou montant de paiement invalide.';
  END IF;

  PERFORM public.buyer_wallet_post(
    t.user_id, 'kobara-topup:' || t.id::text, 'topup', t.net_amount_cents,
    'wallet_funding', t.id::text, 'kobara', p_event_id,
    'Recharge acheteur confirmée après retenue des frais VAlex'
  );
  UPDATE public.buyer_wallet_topups
  SET status = 'paid', provider_event_id = p_event_id,
      provider_reference = COALESCE(provider_reference, p_reference), paid_at = now()
  WHERE id = t.id;
  RETURN 'paid';
END
$function$;

CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle_v2(
  p_topup_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_reference text,
  p_method text,
  p_amount_cents bigint,
  p_provider text,
  p_provider_fee_cents bigint
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  t public.buyer_wallet_topups%rowtype;
BEGIN
  IF p_provider NOT IN ('kobara', 'tranzak') OR p_event_id IS NULL
     OR length(trim(p_event_id)) < 4 OR p_provider_fee_cents IS NULL OR p_provider_fee_cents < 0 THEN
    RAISE EXCEPTION 'Événement de paiement invalide.';
  END IF;
  SELECT * INTO t FROM public.buyer_wallet_topups WHERE id = p_topup_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rechargement acheteur inconnu.'; END IF;
  IF t.provider <> p_provider OR t.environment <> p_environment OR t.method <> p_method OR
     (t.provider_payment_id IS NOT NULL AND t.provider_payment_id <> p_payment_id) THEN
    RAISE EXCEPTION 'Le webhook ne correspond pas à la session.';
  END IF;
  IF t.status = 'paid' THEN RETURN 'duplicate_paid'; END IF;

  -- Keep timeout failures recoverable only from a real signed success event
  -- for the persisted payment ID, when no provider event was previously stored.
  IF t.status = 'failed' AND t.provider_event_id IS NULL
     AND t.provider_payment_id IS NOT NULL AND p_event_type = 'payment.succeeded' THEN
    NULL;
  ELSIF t.status NOT IN ('created', 'pending', 'review') THEN
    RETURN t.status;
  END IF;

  IF p_event_type = 'payment.failed' THEN
    UPDATE public.buyer_wallet_topups
    SET status = 'failed', provider_event_id = p_event_id, provider_fee_cents = 0
    WHERE id = t.id;
    RETURN 'failed';
  END IF;
  IF p_event_type = 'payment.expired' THEN
    UPDATE public.buyer_wallet_topups
    SET status = 'expired', provider_event_id = p_event_id, provider_fee_cents = 0
    WHERE id = t.id;
    RETURN 'expired';
  END IF;
  IF p_event_type <> 'payment.succeeded' OR p_amount_cents <> t.charge_amount_cents THEN
    RAISE EXCEPTION 'Événement ou montant de paiement invalide.';
  END IF;

  PERFORM public.buyer_wallet_post(
    t.user_id, 'wallet-topup:' || p_provider || ':' || t.id::text,
    'topup', t.net_amount_cents, 'wallet_funding', t.id::text, p_provider,
    p_event_id, 'Recharge acheteur confirmée après retenue des frais VAlex'
  );
  UPDATE public.buyer_wallet_topups
  SET status = 'paid', provider_event_id = p_event_id,
      provider_reference = COALESCE(provider_reference, p_reference),
      provider_fee_cents = p_provider_fee_cents, paid_at = now()
  WHERE id = t.id;
  RETURN 'paid';
END
$function$;

COMMENT ON FUNCTION public.buyer_wallet_topup_settle(uuid,text,text,text,text,text,text,bigint,text)
IS 'Settlement de recharges acheteur Kobara; autorise un succès signé tardif uniquement pour une tentative clôturée localement sans événement fournisseur.';
COMMENT ON FUNCTION public.buyer_wallet_topup_settle_v2(uuid,text,text,text,text,text,text,bigint,text,bigint)
IS 'Settlement de recharges acheteur multi-prestataire; autorise un succès signé tardif uniquement pour une tentative clôturée localement sans événement fournisseur.';
