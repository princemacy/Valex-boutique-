-- Empêche les attributions multiples pendant la fenêtre de commission calculée depuis le lancement.
CREATE OR REPLACE FUNCTION public.influencer_shop_access_decide(
  p_request_id uuid,
  p_approve boolean,
  p_access_level text DEFAULT 'publisher'::text,
  p_permissions text[] DEFAULT ARRAY['products.read'::text, 'products.create'::text, 'products.update'::text, 'media.manage'::text, 'metrics.views'::text],
  p_note text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_req public.influencer_shop_access_requests%rowtype;
  v_shop public.shops%rowtype;
  v_attribution uuid;
  v_access uuid;
  v_start timestamptz := now();
  v_end timestamptz;
  v_term integer := 365;
  v_rate integer := 500;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  SELECT * INTO v_req FROM public.influencer_shop_access_requests WHERE id=p_request_id FOR UPDATE;
  IF v_req.id IS NULL OR v_req.status<>'pending' THEN RAISE EXCEPTION 'Demande introuvable ou deja traitee.'; END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id=v_req.shop_id AND owner_id=v_user FOR UPDATE;
  IF v_shop.id IS NULL THEN RAISE EXCEPTION 'Seul le proprietaire peut decider.'; END IF;

  IF NOT p_approve THEN
    UPDATE public.influencer_shop_access_requests
    SET status='rejected',decided_at=now(),decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
    WHERE id=v_req.id;
    RETURN NULL;
  END IF;

  IF p_access_level NOT IN ('publisher','manager','extended')
     OR p_permissions IS NULL OR NOT ('products.read'=ANY(p_permissions))
     OR NOT (p_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     OR NOT (p_permissions <@ v_req.requested_permissions)
     OR (p_access_level='publisher' AND ('orders.read'=ANY(p_permissions) OR 'shop.content.update'=ANY(p_permissions)))
     OR (p_access_level='manager' AND 'shop.content.update'=ANY(p_permissions))
     OR ('orders.customer_name'=ANY(p_permissions) AND NOT ('orders.read'=ANY(p_permissions))) THEN
    RAISE EXCEPTION 'Les droits accordes doivent etre un sous-ensemble des droits demandes et du niveau choisi.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.influencer_applications WHERE user_id=v_req.influencer_id AND status='verified') THEN
    RAISE EXCEPTION 'Le compte influenceur n est plus verifie.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_invitations
    WHERE id=v_req.invitation_id AND accepted_by=v_user AND influencer_id=v_req.influencer_id AND status='shop_created'
  ) THEN RAISE EXCEPTION 'Consentement initial du vendeur introuvable.'; END IF;

  IF v_shop.launched_at IS NOT NULL AND v_shop.launched_at + interval '12 months' <= now() THEN
    RAISE EXCEPTION 'La période de commission de 12 mois de cette boutique est terminée.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_attributions a
    WHERE a.shop_id=v_req.shop_id
      AND (v_shop.launched_at IS NULL OR v_shop.launched_at + interval '12 months' > v_start)
  ) THEN
    RAISE EXCEPTION 'Cette boutique est deja liee a un influenceur pour sa periode de commission.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.referral_attributions r WHERE r.shop_id=v_req.shop_id AND r.status='active') THEN
    RAISE EXCEPTION 'Cette boutique possede deja une attribution de parrainage existante.';
  END IF;

  SELECT seller_commission_rate_bps,seller_commission_term_days
  INTO v_rate,v_term FROM public.influencer_program_config WHERE singleton=true;
  v_rate := coalesce(v_rate,500);
  v_term := coalesce(v_term,365);
  IF v_rate<>500 OR v_term<>365 THEN RAISE EXCEPTION 'La configuration contractuelle du programme est invalide.'; END IF;

  v_end := CASE WHEN v_shop.launched_at IS NULL THEN v_start + interval '365 days'
                ELSE v_shop.launched_at + interval '12 months' END;
  IF v_end <= v_start THEN RAISE EXCEPTION 'La période de commission de cette boutique est terminée.'; END IF;

  INSERT INTO public.influencer_shop_attributions(
    shop_id,seller_id,influencer_id,invitation_id,access_request_id,
    commission_rate_bps,starts_at,ends_at,accepted_at
  ) VALUES (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.invitation_id,v_req.id,
    v_rate,v_start,v_end,v_start
  ) RETURNING id INTO v_attribution;

  INSERT INTO public.influencer_shop_access(
    shop_id,seller_id,influencer_id,access_request_id,access_level,permissions,status,granted_by
  ) VALUES (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.id,p_access_level,p_permissions,'active',v_user
  ) RETURNING id INTO v_access;

  UPDATE public.influencer_shop_access_requests
  SET status='approved',decided_at=now(),decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
  WHERE id=v_req.id;
  UPDATE public.influencer_shop_invitations
  SET status='authorized',shop_id=v_req.shop_id,updated_at=now()
  WHERE id=v_req.invitation_id;
  RETURN v_access;
END;
$function$;
NOTIFY pgrst, 'reload schema';