-- VAlex: commission unique de 5 % pendant les 12 mois suivant le lancement public.
-- Le lancement est la première approbation publique de la boutique.
-- Aucun paiement, portefeuille, frais de paiement ou commission déjà enregistrée n'est recalculé.

ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS launched_at timestamptz;

ALTER TABLE public.seller_partner_agreements
  ADD COLUMN IF NOT EXISTS commission_launch_at timestamptz;

UPDATE public.shops
SET launched_at = COALESCE(approved_at, created_at)
WHERE status::text = 'approved'
  AND launched_at IS NULL;

ALTER TABLE public.influencer_shop_attributions
  ALTER COLUMN commission_rate_bps SET DEFAULT 500;

ALTER TABLE public.influencer_commissions
  ALTER COLUMN rate_bps SET DEFAULT 500;

ALTER TABLE public.influencer_program_config
  DROP CONSTRAINT IF EXISTS influencer_program_config_seller_commission_rate_bps_check;

UPDATE public.influencer_program_config
SET seller_commission_rate_bps = 500,
    seller_commission_term_days = 365,
    updated_at = now()
WHERE singleton = true;

ALTER TABLE public.influencer_program_config
  ADD CONSTRAINT influencer_program_config_seller_commission_rate_bps_check
  CHECK (seller_commission_rate_bps = 500);

COMMENT ON COLUMN public.shops.launched_at IS
  'Date immuable du premier passage de la boutique au statut approuvé/public. Base de calcul de la fenêtre de commission de 12 mois.';
COMMENT ON COLUMN public.seller_partner_agreements.commission_launch_at IS
  'Date de lancement public de la boutique utilisée pour borner la période contractuelle de commission.';

CREATE OR REPLACE FUNCTION private.stamp_shop_launch_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF NEW.status::text = 'approved' THEN
    NEW.launched_at := COALESCE(NEW.launched_at, NEW.approved_at, now());
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.stamp_shop_launch_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_shop_launch_timestamp ON public.shops;
CREATE TRIGGER zz_shop_launch_timestamp
BEFORE INSERT OR UPDATE ON public.shops
FOR EACH ROW EXECUTE FUNCTION private.stamp_shop_launch_at();

CREATE OR REPLACE FUNCTION private.sync_shop_partner_commission_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF NEW.status::text = 'approved' AND NEW.launched_at IS NOT NULL THEN
    UPDATE public.seller_partner_agreements a
    SET commission_launch_at = NEW.launched_at,
        starts_at = GREATEST(a.accepted_at, NEW.launched_at),
        ends_at = NEW.launched_at + interval '12 months',
        term_days = 365,
        updated_at = now()
    WHERE a.shop_id = NEW.id
      AND a.status = 'active'
      AND a.commission_launch_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.sync_shop_partner_commission_window() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS shops_sync_partner_commission_window ON public.shops;
CREATE TRIGGER shops_sync_partner_commission_window
AFTER INSERT OR UPDATE ON public.shops
FOR EACH ROW EXECUTE FUNCTION private.sync_shop_partner_commission_window();

CREATE OR REPLACE FUNCTION public.seller_partner_invitation_decide(
  p_token text,
  p_accept boolean,
  p_permissions text[] DEFAULT '{}'::text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_email text;
  v_inv public.seller_partner_invitations%rowtype;
  v_id uuid;
  v_launch timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_allowed text[] := ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name',
    'shop.content.update'
  ];
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  SELECT lower(email) INTO v_email
  FROM auth.users
  WHERE id = v_user AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirmez votre adresse e-mail VAlex avant de répondre.'; END IF;
  IF coalesce(p_token,'') = '' THEN RAISE EXCEPTION 'Invitation invalide.'; END IF;

  SELECT * INTO v_inv
  FROM public.seller_partner_invitations
  WHERE token_hash = encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
  FOR UPDATE;

  IF v_inv.id IS NULL OR v_inv.status <> 'pending' OR v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation expirée, annulée ou déjà utilisée.';
  END IF;
  IF v_email <> v_inv.invited_email THEN
    RAISE EXCEPTION 'Cette invitation a été envoyée à une autre adresse e-mail.';
  END IF;
  IF v_user = v_inv.seller_id THEN RAISE EXCEPTION 'Le vendeur ne peut pas accepter sa propre invitation.'; END IF;

  IF NOT p_accept THEN
    UPDATE public.seller_partner_invitations
    SET status = 'declined', accepted_by = v_user, accepted_at = now(), updated_at = now()
    WHERE id = v_inv.id;
    RETURN NULL;
  END IF;

  IF p_permissions IS NULL OR NOT (p_permissions <@ v_allowed) THEN
    RAISE EXCEPTION 'Liste de permissions invalide.';
  END IF;

  SELECT s.launched_at INTO v_launch
  FROM public.shops s
  WHERE s.id = v_inv.shop_id;

  IF v_launch IS NOT NULL AND v_launch + interval '12 months' <= now() THEN
    RAISE EXCEPTION 'La période de commission de 12 mois de cette boutique est terminée.';
  END IF;

  UPDATE public.seller_partner_agreements
  SET status = 'expired', updated_at = now()
  WHERE shop_id = v_inv.shop_id AND partner_id = v_user
    AND status = 'active' AND ends_at <= now();

  IF EXISTS (
    SELECT 1 FROM public.seller_partner_agreements
    WHERE shop_id = v_inv.shop_id AND partner_id = v_user
      AND status = 'active' AND ends_at > now()
  ) THEN
    RAISE EXCEPTION 'Un partenariat actif existe déjà pour ce compte et cette boutique.';
  END IF;

  v_start := CASE WHEN v_launch IS NULL THEN now() ELSE GREATEST(now(), v_launch) END;
  v_end := CASE WHEN v_launch IS NULL THEN now() + interval '365 days'
                ELSE v_launch + interval '12 months' END;
  IF v_end <= v_start THEN
    RAISE EXCEPTION 'La période de commission de cette boutique est terminée.';
  END IF;

  INSERT INTO public.seller_partner_agreements(
    shop_id,seller_id,partner_id,invitation_id,permissions,accepted_terms,
    commission_rate_bps,term_days,starts_at,ends_at,commission_launch_at
  )
  VALUES (
    v_inv.shop_id,v_inv.seller_id,v_user,v_inv.id,'{}'::text[],true,
    500,365,v_start,v_end,v_launch
  )
  RETURNING id INTO v_id;

  UPDATE public.seller_partner_invitations
  SET status = 'accepted', accepted_by = v_user, accepted_at = now(), updated_at = now()
  WHERE id = v_inv.id;

  RETURN v_id;
END;
$function$;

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

  SELECT * INTO v_req FROM public.influencer_shop_access_requests
  WHERE id=p_request_id
  FOR UPDATE;
  IF v_req.id IS NULL OR v_req.status<>'pending' THEN
    RAISE EXCEPTION 'Demande introuvable ou deja traitee.';
  END IF;

  SELECT * INTO v_shop FROM public.shops
  WHERE id=v_req.shop_id AND owner_id=v_user
  FOR UPDATE;
  IF v_shop.id IS NULL THEN RAISE EXCEPTION 'Seul le proprietaire peut decider.'; END IF;

  IF NOT p_approve THEN
    UPDATE public.influencer_shop_access_requests
    SET status='rejected',decided_at=now(),
        decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
    WHERE id=v_req.id;
    RETURN NULL;
  END IF;

  IF p_access_level NOT IN ('publisher','manager','extended')
     OR p_permissions IS NULL
     OR NOT ('products.read'=ANY(p_permissions))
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

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_applications
    WHERE user_id=v_req.influencer_id AND status='verified'
  ) THEN RAISE EXCEPTION 'Le compte influenceur n est plus verifie.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_invitations
    WHERE id=v_req.invitation_id AND accepted_by=v_user
      AND influencer_id=v_req.influencer_id
      AND status='shop_created'
  ) THEN RAISE EXCEPTION 'Consentement initial du vendeur introuvable.'; END IF;

  IF v_shop.launched_at IS NOT NULL AND v_shop.launched_at + interval '12 months' <= now() THEN
    RAISE EXCEPTION 'La période de commission de 12 mois de cette boutique est terminée.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_attributions a
    WHERE a.shop_id=v_req.shop_id AND a.ends_at>v_start
  ) THEN
    RAISE EXCEPTION 'Cette boutique est deja liee a un influenceur pour une periode garantie.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.referral_attributions r
    WHERE r.shop_id=v_req.shop_id AND r.status='active'
  ) THEN
    RAISE EXCEPTION 'Cette boutique possede deja une attribution de parrainage existante.';
  END IF;

  SELECT seller_commission_rate_bps,seller_commission_term_days
  INTO v_rate,v_term
  FROM public.influencer_program_config
  WHERE singleton=true;
  v_rate := coalesce(v_rate,500);
  v_term := coalesce(v_term,365);
  IF v_rate<>500 OR v_term<>365 THEN
    RAISE EXCEPTION 'La configuration contractuelle du programme est invalide.';
  END IF;

  v_end := CASE WHEN v_shop.launched_at IS NULL
                THEN v_start + interval '365 days'
                ELSE v_shop.launched_at + interval '12 months' END;
  IF v_end <= v_start THEN
    RAISE EXCEPTION 'La période de commission de cette boutique est terminée.';
  END IF;

  INSERT INTO public.influencer_shop_attributions(
    shop_id,seller_id,influencer_id,invitation_id,access_request_id,
    commission_rate_bps,starts_at,ends_at,accepted_at
  ) VALUES (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.invitation_id,v_req.id,
    v_rate,v_start,v_end,v_start
  ) RETURNING id INTO v_attribution;

  INSERT INTO public.influencer_shop_access(
    shop_id,seller_id,influencer_id,access_request_id,
    access_level,permissions,status,granted_by
  ) VALUES (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.id,
    p_access_level,p_permissions,'active',v_user
  ) RETURNING id INTO v_access;

  UPDATE public.influencer_shop_access_requests
  SET status='approved',decided_at=now(),
      decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
  WHERE id=v_req.id;
  UPDATE public.influencer_shop_invitations
  SET status='authorized',shop_id=v_req.shop_id,updated_at=now()
  WHERE id=v_req.invitation_id;

  RETURN v_access;
END;
$function$;

CREATE OR REPLACE FUNCTION private.influencer_order_commission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_attr public.influencer_shop_attributions%rowtype;
  v_agreement public.seller_partner_agreements%rowtype;
  v_base bigint;
  v_amount bigint;
  v_rate integer;
  v_hold integer;
  v_partner uuid;
  v_seller uuid;
  v_attribution uuid;
  v_agreement_id uuid;
  v_launch timestamptz;
BEGIN
  IF NEW.status::text <> 'delivered' OR NEW.payment_status NOT IN ('received','paid') THEN
    RETURN NEW;
  END IF;
  IF OLD.status::text = 'delivered' AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN
    RETURN NEW;
  END IF;

  SELECT s.launched_at INTO v_launch
  FROM public.shops s
  WHERE s.id = NEW.shop_id;
  IF v_launch IS NULL
     OR NEW.created_at < v_launch
     OR NEW.created_at >= v_launch + interval '12 months' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_agreement
  FROM public.seller_partner_agreements a
  WHERE a.shop_id = NEW.shop_id
    AND NEW.created_at >= GREATEST(a.starts_at, v_launch)
    AND NEW.created_at < LEAST(a.ends_at, v_launch + interval '12 months')
    AND a.status IN ('active','expired','revoked','renewed','suspended')
    AND (a.status <> 'revoked' OR (a.revoked_at IS NOT NULL AND NEW.created_at < a.revoked_at))
    AND NOT EXISTS (
      SELECT 1
      FROM public.seller_partner_suspensions sh
      WHERE sh.agreement_id = a.id
        AND NEW.created_at >= sh.suspended_at
        AND (sh.resumed_at IS NULL OR NEW.created_at < sh.resumed_at)
    )
  ORDER BY a.starts_at DESC
  LIMIT 1;

  IF v_agreement.id IS NOT NULL THEN
    v_partner := v_agreement.partner_id;
    v_seller := v_agreement.seller_id;
    v_rate := v_agreement.commission_rate_bps;
    v_agreement_id := v_agreement.id;
    v_attribution := NULL;
  ELSE
    SELECT * INTO v_attr
    FROM public.influencer_shop_attributions a
    WHERE a.shop_id = NEW.shop_id
      AND NEW.created_at >= GREATEST(a.starts_at, v_launch)
      AND NEW.created_at < v_launch + interval '12 months'
    ORDER BY a.starts_at DESC
    LIMIT 1;
    IF v_attr.id IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (
      SELECT 1 FROM public.referral_attributions r
      WHERE r.shop_id = NEW.shop_id AND r.status = 'active'
    ) THEN RETURN NEW; END IF;
    v_partner := v_attr.influencer_id;
    v_seller := v_attr.seller_id;
    v_rate := v_attr.commission_rate_bps;
    v_attribution := v_attr.id;
    v_agreement_id := NULL;
  END IF;

  IF v_partner IS NULL OR v_seller IS NULL OR v_partner = v_seller THEN
    RETURN NEW;
  END IF;

  v_base := GREATEST(COALESCE(NEW.subtotal_cents,0) - COALESCE(NEW.discount_cents,0),0);
  v_amount := (v_base * v_rate + 5000) / 10000;
  IF v_base <= 0 OR v_amount <= 0 THEN RETURN NEW; END IF;

  SELECT commission_hold_days INTO v_hold
  FROM public.influencer_program_config
  WHERE singleton = true;
  v_hold := COALESCE(v_hold,7);

  INSERT INTO public.influencer_commissions(
    order_id,shop_id,seller_id,influencer_id,attribution_id,
    seller_partner_agreement_id,base_cents,rate_bps,amount_cents,status,available_at
  )
  VALUES (
    NEW.id,NEW.shop_id,v_seller,v_partner,v_attribution,
    v_agreement_id,v_base,v_rate,v_amount,'pending',
    COALESCE(NEW.delivered_at,now()) + make_interval(days => v_hold)
  )
  ON CONFLICT(order_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_my_shops()
RETURNS TABLE(
  shop_id uuid,
  shop_name text,
  shop_slug text,
  access_level text,
  permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
  SELECT a.shop_id,s.name,s.slug,a.access_level,a.permissions,a.granted_at,
         at.commission_rate_bps,
         CASE WHEN s.launched_at IS NOT NULL THEN s.launched_at + interval '12 months' ELSE NULL END
  FROM public.influencer_shop_access a
  JOIN public.shops s ON s.id=a.shop_id
  JOIN public.influencer_applications i ON i.user_id=a.influencer_id
  LEFT JOIN LATERAL (
    SELECT x.commission_rate_bps
    FROM public.influencer_shop_attributions x
    WHERE x.shop_id=a.shop_id AND x.influencer_id=a.influencer_id
    ORDER BY x.starts_at DESC LIMIT 1
  ) at ON true
  WHERE a.influencer_id=(SELECT auth.uid())
    AND a.status='active' AND i.status='verified'
  ORDER BY a.granted_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_seller_access_list(p_shop_id uuid)
RETURNS TABLE(
  access_id uuid,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  access_level text,
  permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz,
  access_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.shops WHERE id=p_shop_id AND owner_id=(SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Seul le proprietaire peut consulter les acces de cette boutique.';
  END IF;

  RETURN QUERY
  SELECT a.id,a.influencer_id,app.public_name,app.bio,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'platform',sa.platform,'handle',sa.handle,'profile_url',sa.profile_url,
        'follower_count',sa.follower_count,'verification_status',sa.verification_status
      ) ORDER BY sa.platform)
      FROM public.influencer_social_accounts sa WHERE sa.user_id=a.influencer_id
    ),'[]'::jsonb),
    a.access_level,a.permissions,a.granted_at,
    at.commission_rate_bps,
    CASE WHEN s.launched_at IS NOT NULL THEN s.launched_at + interval '12 months' ELSE NULL END,
    a.status
  FROM public.influencer_shop_access a
  JOIN public.shops s ON s.id=a.shop_id
  JOIN public.influencer_applications app ON app.user_id=a.influencer_id
  LEFT JOIN public.influencer_shop_attributions at
    ON at.shop_id=a.shop_id AND at.influencer_id=a.influencer_id
  WHERE a.shop_id=p_shop_id
  ORDER BY a.granted_at DESC;
END;
$function$;

NOTIFY pgrst, 'reload schema';
