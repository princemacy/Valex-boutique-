-- VAlex Ambassadeur: le vendeur fixe lui-même la commission pour sa boutique.
-- 200 bps = 2.00 %, 2500 bps = 25.00 %. Toute valeur au centième est admise.
-- Le taux est figé dans l'attribution au moment où le vendeur autorise l'ambassadeur.
-- Les commissions, paiements et historiques déjà enregistrés ne sont pas recalculés.

ALTER TABLE public.influencer_program_config
  DROP CONSTRAINT IF EXISTS influencer_program_config_seller_commission_rate_bps_check,
  ADD CONSTRAINT influencer_program_config_seller_commission_rate_bps_check
    CHECK (seller_commission_rate_bps BETWEEN 200 AND 2500);

ALTER TABLE public.influencer_shop_attributions
  DROP CONSTRAINT IF EXISTS influencer_shop_attributions_commission_rate_bps_check,
  ADD CONSTRAINT influencer_shop_attributions_commission_rate_bps_check
    CHECK (commission_rate_bps BETWEEN 200 AND 2500),
  ALTER COLUMN commission_rate_bps DROP DEFAULT;

ALTER TABLE public.influencer_commissions
  DROP CONSTRAINT IF EXISTS influencer_commissions_rate_bps_check,
  ADD CONSTRAINT influencer_commissions_rate_bps_check
    CHECK (rate_bps BETWEEN 200 AND 2500),
  ALTER COLUMN rate_bps DROP DEFAULT;

COMMENT ON COLUMN public.influencer_shop_attributions.commission_rate_bps IS
  'Taux choisi par le propriétaire de la boutique lors de l’autorisation de l’ambassadeur. 200 = 2 %, 2500 = 25 %%.';
COMMENT ON COLUMN public.influencer_commissions.rate_bps IS
  'Copie immuable du taux vendeur choisi dans l’attribution au moment où la commission est créée.';

-- Remove the historic trigger that silently overwrote every new rate with 5 %%.
DROP TRIGGER IF EXISTS influencer_attribution_5pct_rate_trg
  ON public.influencer_shop_attributions;
DROP FUNCTION IF EXISTS private.enforce_influencer_attribution_5pct();

CREATE OR REPLACE FUNCTION private.validate_influencer_attribution_commission_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF NEW.commission_rate_bps IS NULL
     OR NEW.commission_rate_bps < 200
     OR NEW.commission_rate_bps > 2500 THEN
    RAISE EXCEPTION 'Le taux de commission doit être compris entre 2 %% et 25 %% inclus.';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.validate_influencer_attribution_commission_rate()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER influencer_attribution_commission_range_trg
BEFORE INSERT ON public.influencer_shop_attributions
FOR EACH ROW
EXECUTE FUNCTION private.validate_influencer_attribution_commission_rate();

-- New approval RPC: the authenticated shop owner must supply the exact rate.
CREATE OR REPLACE FUNCTION public.influencer_shop_access_decide(
  p_request_id uuid,
  p_approve boolean,
  p_access_level text,
  p_permissions text[],
  p_commission_rate_bps integer,
  p_note text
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
  v_rate integer := p_commission_rate_bps;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous.';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'Choisissez explicitement d’accepter ou de refuser.';
  END IF;

  SELECT * INTO v_req
  FROM public.influencer_shop_access_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Demande introuvable ou déjà traitée.';
  END IF;

  SELECT * INTO v_shop
  FROM public.shops
  WHERE id = v_req.shop_id AND owner_id = v_user
  FOR UPDATE;

  IF v_shop.id IS NULL THEN
    RAISE EXCEPTION 'Seul le propriétaire peut décider.';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.influencer_shop_access_requests
    SET status = 'rejected',
        decided_at = now(),
        decision_note = nullif(left(trim(coalesce(p_note,'')),1000),'')
    WHERE id = v_req.id;
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.influencer_ambassador_applications
    WHERE user_id = v_req.influencer_id AND status = 'approved'
  ) THEN
    IF v_rate IS NULL OR v_rate < 200 OR v_rate > 2500 THEN
      RAISE EXCEPTION 'Vous devez choisir une commission comprise entre 2 %% et 25 %% inclus.';
    END IF;
  ELSIF EXISTS (
    SELECT 1 FROM public.influencer_applications
    WHERE user_id = v_req.influencer_id AND status = 'verified'
  ) THEN
    IF v_rate IS DISTINCT FROM 500 THEN
      RAISE EXCEPTION 'Le taux du programme Influenceur historique reste fixé à 5 %%.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Le compte Influenceur ou Ambassadeur n’est pas approuvé.';
  END IF;

  IF p_access_level NOT IN ('publisher','manager','extended')
     OR p_permissions IS NULL
     OR NOT ('products.read' = ANY(p_permissions))
     OR NOT (p_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     OR NOT (p_permissions <@ v_req.requested_permissions)
     OR (p_access_level = 'publisher'
         AND ('orders.read' = ANY(p_permissions) OR 'shop.content.update' = ANY(p_permissions)))
     OR (p_access_level = 'manager' AND 'shop.content.update' = ANY(p_permissions))
     OR ('orders.customer_name' = ANY(p_permissions)
         AND NOT ('orders.read' = ANY(p_permissions))) THEN
    RAISE EXCEPTION 'Les droits accordés doivent être un sous-ensemble des droits demandés et du niveau choisi.';
  END IF;

  IF NOT private.influencer_program_user_is_approved(v_req.influencer_id) THEN
    RAISE EXCEPTION 'Le compte Ambassadeur ou Influenceur n’est plus approuvé.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.influencer_shop_invitations
    WHERE id = v_req.invitation_id
      AND accepted_by = v_user
      AND influencer_id = v_req.influencer_id
      AND status = 'shop_created'
  ) THEN
    RAISE EXCEPTION 'Consentement initial du vendeur introuvable.';
  END IF;

  IF v_shop.launched_at IS NOT NULL
     AND v_shop.launched_at + interval '12 months' <= now() THEN
    RAISE EXCEPTION 'La période de commission de 12 mois de cette boutique est terminée.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.influencer_shop_attributions a
    WHERE a.shop_id = v_req.shop_id
      AND (v_shop.launched_at IS NULL OR v_shop.launched_at + interval '12 months' > v_start)
  ) THEN
    RAISE EXCEPTION 'Cette boutique est déjà liée à un ambassadeur pour sa période de commission.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.referral_attributions r
    WHERE r.shop_id = v_req.shop_id AND r.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cette boutique possède déjà une attribution de parrainage existante.';
  END IF;

  v_end := CASE
    WHEN v_shop.launched_at IS NULL THEN v_start + interval '365 days'
    ELSE v_shop.launched_at + interval '12 months'
  END;
  IF v_end <= v_start THEN
    RAISE EXCEPTION 'La période de commission de cette boutique est terminée.';
  END IF;

  INSERT INTO public.influencer_shop_attributions(
    shop_id,seller_id,influencer_id,invitation_id,access_request_id,
    commission_rate_bps,starts_at,ends_at,accepted_at
  )
  VALUES(
    v_req.shop_id,v_user,v_req.influencer_id,v_req.invitation_id,v_req.id,
    v_rate,v_start,v_end,v_start
  )
  RETURNING id INTO v_attribution;

  INSERT INTO public.influencer_shop_access(
    shop_id,seller_id,influencer_id,access_request_id,
    access_level,permissions,status,granted_by
  )
  VALUES(
    v_req.shop_id,v_user,v_req.influencer_id,v_req.id,
    p_access_level,p_permissions,'active',v_user
  )
  RETURNING id INTO v_access;

  UPDATE public.influencer_shop_access_requests
  SET status = 'approved',
      decided_at = now(),
      decision_note = nullif(left(trim(coalesce(p_note,'')),1000),'')
  WHERE id = v_req.id;

  UPDATE public.influencer_shop_invitations
  SET status = 'authorized',shop_id = v_req.shop_id,updated_at = now()
  WHERE id = v_req.invitation_id;

  RETURN v_access;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_shop_access_decide(uuid,boolean,text,text[],integer,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_shop_access_decide(uuid,boolean,text,text[],integer,text)
  TO authenticated;

-- Keep the separate historical Influencer path working at its existing 5 %%.
-- Ambassador approvals must use the six-argument RPC and explicitly supply the
-- shop owner's chosen rate. Declines remain compatible with both programs.
CREATE OR REPLACE FUNCTION public.influencer_shop_access_decide(
  p_request_id uuid,
  p_approve boolean,
  p_access_level text DEFAULT 'publisher',
  p_permissions text[] DEFAULT ARRAY[
    'products.read','products.create','products.update','media.manage','metrics.views'
  ]::text[],
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_influencer uuid;
BEGIN
  IF p_approve IS DISTINCT FROM true THEN
    RETURN public.influencer_shop_access_decide(
      p_request_id,false,p_access_level,p_permissions,NULL::integer,p_note
    );
  END IF;

  SELECT influencer_id INTO v_influencer
  FROM public.influencer_shop_access_requests
  WHERE id = p_request_id;

  IF EXISTS (
    SELECT 1 FROM public.influencer_ambassador_applications
    WHERE user_id = v_influencer AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Le programme Ambassadeur exige le taux choisi par le vendeur (2 %% à 25 %%).';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_applications
    WHERE user_id = v_influencer AND status = 'verified'
  ) THEN
    RAISE EXCEPTION 'Le compte Influenceur ou Ambassadeur n’est pas approuvé.';
  END IF;

  RETURN public.influencer_shop_access_decide(
    p_request_id,true,p_access_level,p_permissions,500,p_note
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_shop_access_decide(uuid,boolean,text,text[],text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_shop_access_decide(uuid,boolean,text,text[],text)
  TO authenticated;

COMMENT ON FUNCTION public.influencer_shop_access_decide(uuid,boolean,text,text[],integer,text) IS
  'Le propriétaire accorde les permissions et choisit lui-même un taux de commission de 2 %% à 25 %% inclus.';

NOTIFY pgrst, 'reload schema';
