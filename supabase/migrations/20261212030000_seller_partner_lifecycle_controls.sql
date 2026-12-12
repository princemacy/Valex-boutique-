-- VAlex seller-partner lifecycle: temporary suspension and explicit mutual renewal.
-- Suspension history is retained so orders created during a suspended interval
-- never earn a partner commission, even after the agreement is resumed.

ALTER TABLE public.seller_partner_agreements
  ALTER COLUMN invitation_id DROP NOT NULL;

ALTER TABLE public.seller_partner_agreements
  DROP CONSTRAINT IF EXISTS seller_partner_agreements_status_check;

ALTER TABLE public.seller_partner_agreements
  ADD CONSTRAINT seller_partner_agreements_status_check
  CHECK (status IN ('active','suspended','expired','revoked','renewed'));

CREATE TABLE IF NOT EXISTS public.seller_partner_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES public.seller_partner_agreements(id) ON DELETE RESTRICT,
  suspended_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  suspended_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  resumed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  resumed_at timestamptz,
  CHECK ((resumed_at IS NULL AND resumed_by IS NULL) OR (resumed_at IS NOT NULL AND resumed_by IS NOT NULL)),
  CHECK (resumed_at IS NULL OR resumed_at > suspended_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_partner_one_active_contract_idx
  ON public.seller_partner_agreements(shop_id, partner_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS seller_partner_suspensions_open_idx
  ON public.seller_partner_suspensions(agreement_id, suspended_at DESC)
  WHERE resumed_at IS NULL;

ALTER TABLE public.seller_partner_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_partner_suspensions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.seller_partner_renewal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id uuid NOT NULL REFERENCES public.seller_partner_agreements(id) ON DELETE RESTRICT,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  partner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (seller_id <> partner_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_partner_renewal_one_pending_idx
  ON public.seller_partner_renewal_requests(agreement_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS seller_partner_renewal_participants_idx
  ON public.seller_partner_renewal_requests(seller_id, partner_id, created_at DESC);

ALTER TABLE public.seller_partner_renewal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_partner_renewal_requests FROM anon, authenticated;
GRANT SELECT ON public.seller_partner_renewal_requests TO authenticated;

DROP POLICY IF EXISTS seller_partner_renewals_read_participants
  ON public.seller_partner_renewal_requests;
CREATE POLICY seller_partner_renewals_read_participants
  ON public.seller_partner_renewal_requests
  FOR SELECT TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR partner_id = (SELECT auth.uid()));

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

  INSERT INTO public.seller_partner_agreements(
    shop_id,seller_id,partner_id,invitation_id,permissions,accepted_terms,
    commission_rate_bps,term_days,starts_at,ends_at
  )
  VALUES (
    v_inv.shop_id,v_inv.seller_id,v_user,v_inv.id,'{}'::text[],true,
    500,365,now(),now() + interval '365 days'
  )
  RETURNING id INTO v_id;

  UPDATE public.seller_partner_invitations
  SET status = 'accepted', accepted_by = v_user, accepted_at = now(), updated_at = now()
  WHERE id = v_inv.id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_suspend(
  p_agreement_id uuid,
  p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_agreement public.seller_partner_agreements%rowtype;
  v_reason text := NULLIF(left(trim(coalesce(p_reason,'')),500),'');
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 5 THEN
    RAISE EXCEPTION 'Une raison de suspension de 5 à 500 caractères est obligatoire.';
  END IF;

  SELECT a.* INTO v_agreement
  FROM public.seller_partner_agreements a
  JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
  WHERE a.id = p_agreement_id
    AND a.seller_id = v_user
    AND a.status = 'active'
    AND a.ends_at > now()
  FOR UPDATE OF a;

  IF v_agreement.id IS NULL THEN RETURN false; END IF;

  INSERT INTO public.seller_partner_suspensions(agreement_id,suspended_by,reason)
  VALUES (v_agreement.id,v_user,v_reason);

  UPDATE public.seller_partner_renewal_requests
  SET status = 'cancelled', updated_at = now()
  WHERE agreement_id = v_agreement.id AND status = 'pending';

  UPDATE public.seller_partner_agreements
  SET status = 'suspended', updated_at = now()
  WHERE id = v_agreement.id AND status = 'active';

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_resume(p_agreement_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_agreement public.seller_partner_agreements%rowtype;
  v_suspension uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  SELECT a.* INTO v_agreement
  FROM public.seller_partner_agreements a
  JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
  WHERE a.id = p_agreement_id
    AND a.seller_id = v_user
    AND a.status = 'suspended'
    AND a.ends_at > now()
  FOR UPDATE OF a;

  IF v_agreement.id IS NULL THEN RETURN false; END IF;

  IF EXISTS (
    SELECT 1 FROM public.seller_partner_agreements a
    WHERE a.shop_id = v_agreement.shop_id
      AND a.partner_id = v_agreement.partner_id
      AND a.status = 'active' AND a.ends_at > now()
      AND a.id <> v_agreement.id
  ) THEN
    RAISE EXCEPTION 'Un autre contrat actif existe déjà pour cette boutique et ce partenaire.';
  END IF;

  SELECT id INTO v_suspension
  FROM public.seller_partner_suspensions
  WHERE agreement_id = v_agreement.id AND resumed_at IS NULL
  ORDER BY suspended_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_suspension IS NULL THEN
    RAISE EXCEPTION 'Historique de suspension introuvable. Le contrat doit être vérifié.';
  END IF;

  UPDATE public.seller_partner_suspensions
  SET resumed_by = v_user, resumed_at = now()
  WHERE id = v_suspension AND resumed_at IS NULL;

  UPDATE public.seller_partner_agreements
  SET status = 'active', updated_at = now()
  WHERE id = v_agreement.id AND status = 'suspended';

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_renewal_request(p_agreement_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_agreement public.seller_partner_agreements%rowtype;
  v_request uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  SELECT a.* INTO v_agreement
  FROM public.seller_partner_agreements a
  JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
  WHERE a.id = p_agreement_id AND a.seller_id = v_user
  FOR UPDATE OF a;

  IF v_agreement.id IS NULL THEN RAISE EXCEPTION 'Contrat introuvable ou accès refusé.'; END IF;

  IF v_agreement.status IN ('active','suspended') AND v_agreement.ends_at <= now() THEN
    UPDATE public.seller_partner_agreements
    SET status = 'expired', updated_at = now()
    WHERE id = v_agreement.id;
    v_agreement.status := 'expired';
  END IF;

  IF v_agreement.status NOT IN ('active','expired') THEN
    RAISE EXCEPTION 'Seul un contrat actif ou arrivé à échéance peut être renouvelé.';
  END IF;

  IF v_agreement.status = 'active' AND v_agreement.ends_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'Le renouvellement est disponible pendant les 30 derniers jours du contrat.';
  END IF;

  UPDATE public.seller_partner_renewal_requests
  SET status = 'expired', updated_at = now()
  WHERE agreement_id = v_agreement.id AND status = 'pending' AND expires_at <= now();

  IF EXISTS (
    SELECT 1 FROM public.seller_partner_renewal_requests r
    WHERE r.agreement_id = v_agreement.id AND r.status = 'pending' AND r.expires_at > now()
  ) THEN
    RAISE EXCEPTION 'Une demande de renouvellement est déjà en attente.';
  END IF;

  INSERT INTO public.seller_partner_renewal_requests(
    agreement_id,shop_id,seller_id,partner_id,requested_by,expires_at
  )
  VALUES (
    v_agreement.id,v_agreement.shop_id,v_agreement.seller_id,v_agreement.partner_id,
    v_user,now() + interval '7 days'
  )
  RETURNING id INTO v_request;

  RETURN v_request;
END;
$function$;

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

CREATE OR REPLACE FUNCTION public.seller_partner_renewal_cancel(p_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  UPDATE public.seller_partner_renewal_requests r
  SET status = 'cancelled', updated_at = now()
  WHERE r.id = p_request_id AND r.seller_id = v_user
    AND r.status = 'pending' AND r.requested_by = v_user
    AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = r.shop_id AND s.owner_id = v_user);

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_revoke(
  p_agreement_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  UPDATE public.seller_partner_agreements a
  SET status = 'revoked',
      permissions = '{}'::text[],
      permissions_updated_at = now(),
      revoked_at = now(),
      revoked_by = v_user,
      revocation_reason = NULLIF(left(trim(coalesce(p_reason,'')),500),''),
      commission_tail_until = now() + interval '365 days',
      updated_at = now()
  WHERE a.id = p_agreement_id
    AND a.seller_id = v_user
    AND a.status IN ('active','suspended')
    AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = a.shop_id AND s.owner_id = v_user);

  IF FOUND THEN
    UPDATE public.seller_partner_renewal_requests
    SET status = 'cancelled', updated_at = now()
    WHERE agreement_id = p_agreement_id AND status = 'pending';
    RETURN true;
  END IF;
  RETURN false;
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
BEGIN
  IF NEW.status::text <> 'delivered' OR NEW.payment_status NOT IN ('received','paid') THEN
    RETURN NEW;
  END IF;
  IF OLD.status::text = 'delivered' AND NEW.payment_status IS NOT DISTINCT FROM OLD.payment_status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_agreement
  FROM public.seller_partner_agreements a
  WHERE a.shop_id = NEW.shop_id
    AND NEW.created_at >= a.starts_at
    AND NEW.created_at < a.ends_at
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
      AND NEW.created_at >= a.starts_at
      AND NEW.created_at < a.ends_at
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

REVOKE ALL ON FUNCTION public.seller_partner_suspend(uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_partner_resume(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_partner_renewal_request(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_partner_renewal_decide(uuid,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_partner_renewal_cancel(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seller_partner_revoke(uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.influencer_order_commission() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.seller_partner_suspend(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_partner_resume(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_partner_renewal_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_partner_renewal_decide(uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_partner_renewal_cancel(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seller_partner_revoke(uuid,text) TO authenticated;

COMMENT ON TABLE public.seller_partner_suspensions IS
  'Immutable suspension intervals for partner agreements; used to exclude orders created during suspension from commission attribution.';
COMMENT ON TABLE public.seller_partner_renewal_requests IS
  'Explicit one-year contract renewal offers initiated by the shop owner and accepted or declined by the partner.';
