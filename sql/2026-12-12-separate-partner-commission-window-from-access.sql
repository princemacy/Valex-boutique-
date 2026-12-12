-- Separate le calendrier de commission du calendrier d'accès au partenariat.
-- starts_at/ends_at continuent de contrôler l'accès; les colonnes commission_* contrôlent seulement la rémunération.

ALTER TABLE public.seller_partner_agreements
  ADD COLUMN IF NOT EXISTS commission_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS commission_ends_at timestamptz;

COMMENT ON COLUMN public.seller_partner_agreements.commission_starts_at IS
  'Début de la période de commission; distinct du début des droits d’accès au partenariat.';
COMMENT ON COLUMN public.seller_partner_agreements.commission_ends_at IS
  'Fin de la période de commission, fixée à 12 mois après le lancement public de la boutique.';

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
        commission_starts_at = GREATEST(a.accepted_at, NEW.launched_at),
        commission_ends_at = NEW.launched_at + interval '12 months',
        updated_at = now()
    WHERE a.shop_id = NEW.id
      AND a.status IN ('active','expired','renewed','suspended')
      AND a.revoked_at IS NULL
      AND a.commission_launch_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.sync_shop_partner_commission_window() FROM PUBLIC, anon, authenticated;

-- Les boutiques déjà approuvées ont leur launched_at historique. On initialise uniquement
-- la fenêtre de commission manquante, sans toucher aux dates d'accès starts_at/ends_at.
UPDATE public.seller_partner_agreements a
SET commission_launch_at = s.launched_at,
    commission_starts_at = GREATEST(a.accepted_at, s.launched_at),
    commission_ends_at = s.launched_at + interval '12 months',
    updated_at = now()
FROM public.shops s
WHERE s.id = a.shop_id
  AND s.launched_at IS NOT NULL
  AND a.status IN ('active','expired','renewed','suspended')
  AND a.revoked_at IS NULL
  AND a.commission_launch_at IS NULL;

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
  v_commission_start timestamptz;
  v_commission_end timestamptz;
  v_allowed text[] := ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
  ];
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  SELECT lower(email) INTO v_email FROM auth.users
  WHERE id = v_user AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirmez votre adresse e-mail VAlex avant de répondre.'; END IF;
  IF coalesce(p_token,'') = '' THEN RAISE EXCEPTION 'Invitation invalide.'; END IF;

  SELECT * INTO v_inv FROM public.seller_partner_invitations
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

  SELECT s.launched_at INTO v_launch FROM public.shops s WHERE s.id = v_inv.shop_id;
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

  IF v_launch IS NOT NULL THEN
    v_commission_start := GREATEST(now(), v_launch);
    v_commission_end := v_launch + interval '12 months';
  ELSE
    v_commission_start := NULL;
    v_commission_end := NULL;
  END IF;

  INSERT INTO public.seller_partner_agreements(
    shop_id,seller_id,partner_id,invitation_id,permissions,accepted_terms,
    commission_rate_bps,term_days,starts_at,ends_at,
    commission_launch_at,commission_starts_at,commission_ends_at
  )
  VALUES (
    v_inv.shop_id,v_inv.seller_id,v_user,v_inv.id,'{}'::text[],true,
    500,365,now(),now() + interval '365 days',
    v_launch,v_commission_start,v_commission_end
  )
  RETURNING id INTO v_id;

  UPDATE public.seller_partner_invitations
  SET status = 'accepted', accepted_by = v_user, accepted_at = now(), updated_at = now()
  WHERE id = v_inv.id;
  RETURN v_id;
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
  IF NEW.status::text <> 'delivered' OR NEW.payment_status NOT IN ('received','paid') THEN RETURN NEW; END IF;
  IF OLD.status::text = 'delivered' AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN RETURN NEW; END IF;

  SELECT s.launched_at INTO v_launch FROM public.shops s WHERE s.id=NEW.shop_id;
  IF v_launch IS NULL OR NEW.created_at < v_launch OR NEW.created_at >= v_launch + interval '12 months' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_agreement
  FROM public.seller_partner_agreements a
  WHERE a.shop_id=NEW.shop_id
    AND a.commission_launch_at=v_launch
    AND a.commission_starts_at IS NOT NULL
    AND NEW.created_at >= a.commission_starts_at
    AND NEW.created_at < a.commission_ends_at
    AND a.status IN ('active','expired','revoked','renewed','suspended')
    AND (a.status <> 'revoked' OR (a.revoked_at IS NOT NULL AND NEW.created_at < a.revoked_at))
    AND NOT EXISTS (
      SELECT 1 FROM public.seller_partner_suspensions sh
      WHERE sh.agreement_id=a.id AND NEW.created_at >= sh.suspended_at
        AND (sh.resumed_at IS NULL OR NEW.created_at < sh.resumed_at)
    )
  ORDER BY a.commission_starts_at DESC,a.accepted_at DESC
  LIMIT 1;

  IF v_agreement.id IS NOT NULL THEN
    v_partner:=v_agreement.partner_id; v_seller:=v_agreement.seller_id;
    v_rate:=v_agreement.commission_rate_bps; v_agreement_id:=v_agreement.id; v_attribution:=NULL;
  ELSE
    SELECT * INTO v_attr FROM public.influencer_shop_attributions a
    WHERE a.shop_id=NEW.shop_id
      AND NEW.created_at >= GREATEST(a.starts_at,v_launch)
      AND NEW.created_at < v_launch + interval '12 months'
    ORDER BY a.starts_at DESC LIMIT 1;
    IF v_attr.id IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (SELECT 1 FROM public.referral_attributions r WHERE r.shop_id=NEW.shop_id AND r.status='active') THEN RETURN NEW; END IF;
    v_partner:=v_attr.influencer_id; v_seller:=v_attr.seller_id;
    v_rate:=v_attr.commission_rate_bps; v_attribution:=v_attr.id; v_agreement_id:=NULL;
  END IF;

  IF v_partner IS NULL OR v_seller IS NULL OR v_partner=v_seller THEN RETURN NEW; END IF;
  v_base:=GREATEST(COALESCE(NEW.subtotal_cents,0)-COALESCE(NEW.discount_cents,0),0);
  v_amount:=(v_base*v_rate+5000)/10000;
  IF v_base<=0 OR v_amount<=0 THEN RETURN NEW; END IF;

  SELECT commission_hold_days INTO v_hold FROM public.influencer_program_config WHERE singleton=true;
  v_hold:=COALESCE(v_hold,7);
  INSERT INTO public.influencer_commissions(
    order_id,shop_id,seller_id,influencer_id,attribution_id,seller_partner_agreement_id,
    base_cents,rate_bps,amount_cents,status,available_at
  ) VALUES (
    NEW.id,NEW.shop_id,v_seller,v_partner,v_attribution,v_agreement_id,
    v_base,v_rate,v_amount,'pending',COALESCE(NEW.delivered_at,now())+make_interval(days=>v_hold)
  ) ON CONFLICT(order_id) DO NOTHING;
  RETURN NEW;
END;
$function$;

NOTIFY pgrst, 'reload schema';