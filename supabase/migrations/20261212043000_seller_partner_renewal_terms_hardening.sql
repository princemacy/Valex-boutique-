CREATE OR REPLACE FUNCTION public.seller_partner_renewal_decide(
  p_request_id uuid,
  p_accept boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_request public.seller_partner_renewal_requests%rowtype;
  v_old public.seller_partner_agreements%rowtype;
  v_new uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF p_accept IS NULL THEN RAISE EXCEPTION 'Choisissez explicitement d’accepter ou de refuser le renouvellement.'; END IF;

  SELECT * INTO v_request
  FROM public.seller_partner_renewal_requests
  WHERE id = p_request_id AND partner_id = v_user
  FOR UPDATE;

  IF v_request.id IS NULL THEN RAISE EXCEPTION 'Demande de renouvellement introuvable.'; END IF;
  IF v_request.status <> 'pending' THEN RAISE EXCEPTION 'Cette demande a déjà été traitée.'; END IF;

  IF v_request.expires_at <= now() THEN
    UPDATE public.seller_partner_renewal_requests
    SET status = 'expired', updated_at = now()
    WHERE id = v_request.id;
    RETURN NULL;
  END IF;

  IF NOT p_accept THEN
    UPDATE public.seller_partner_renewal_requests
    SET status = 'declined', decided_at = now(), updated_at = now()
    WHERE id = v_request.id;
    RETURN NULL;
  END IF;

  SELECT a.* INTO v_old
  FROM public.seller_partner_agreements a
  JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
  WHERE a.id = v_request.agreement_id
    AND a.shop_id = v_request.shop_id
    AND a.seller_id = v_request.seller_id
    AND a.partner_id = v_request.partner_id
  FOR UPDATE OF a;

  IF v_old.id IS NULL THEN RAISE EXCEPTION 'Contrat d’origine introuvable.'; END IF;

  IF v_old.status IN ('active','suspended') AND v_old.ends_at <= now() THEN
    UPDATE public.seller_partner_agreements
    SET status = 'expired', updated_at = now()
    WHERE id = v_old.id;
    v_old.status := 'expired';
  END IF;

  IF v_old.status NOT IN ('active','expired') THEN
    RAISE EXCEPTION 'Ce contrat ne peut plus être renouvelé.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.seller_partner_agreements a
    WHERE a.shop_id = v_old.shop_id AND a.partner_id = v_old.partner_id
      AND a.status = 'active' AND a.ends_at > now()
      AND a.id <> v_old.id
  ) THEN
    RAISE EXCEPTION 'Un autre contrat actif existe déjà pour cette boutique et ce partenaire.';
  END IF;

  UPDATE public.seller_partner_agreements
  SET status = 'renewed', permissions = '{}'::text[],
      permissions_updated_at = now(), updated_at = now()
  WHERE id = v_old.id;

  INSERT INTO public.seller_partner_agreements(
    shop_id,seller_id,partner_id,invitation_id,contract_version,
    commission_rate_bps,term_days,status,permissions,accepted_terms,
    accepted_at,starts_at,ends_at,renewed_from
  )
  VALUES (
    v_old.shop_id,v_old.seller_id,v_old.partner_id,NULL,v_old.contract_version,
    v_old.commission_rate_bps,v_old.term_days,'active',v_old.permissions,true,
    now(),now(),now() + make_interval(days => v_old.term_days),v_old.id
  )
  RETURNING id INTO v_new;

  UPDATE public.seller_partner_renewal_requests
  SET status = 'accepted', decided_at = now(), updated_at = now()
  WHERE id = v_request.id;

  RETURN v_new;
END;
$function$;

COMMENT ON FUNCTION public.seller_partner_renewal_decide(uuid,boolean) IS
  'Partner-only explicit renewal decision. Rejects null decisions and carries forward the previously agreed commission and term.';
