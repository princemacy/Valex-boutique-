-- VAlex — relier les ambassadeurs approuvés au parcours vendeur existant.
-- Aucune commission, commande, attribution ou donnée financière existante n'est recalculée.
-- La règle de commission existante (5 % sur la fenêtre de 12 mois) reste inchangée.

ALTER TABLE public.influencer_shop_invitations
  ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'not_sent',
  ADD COLUMN IF NOT EXISTS email_message_id text,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_last_event_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_error text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.influencer_shop_invitations'::regclass
      AND conname = 'influencer_shop_invitations_email_status_check'
  ) THEN
    ALTER TABLE public.influencer_shop_invitations
      ADD CONSTRAINT influencer_shop_invitations_email_status_check
      CHECK (email_status IN ('not_sent','accepted_by_provider','failed'));
  END IF;
END;
$migration$;

COMMENT ON COLUMN public.influencer_shop_invitations.email_status IS
  'État de prise en charge de l’envoi transactionnel; accepted_by_provider ne garantit pas la livraison en boîte de réception.';

CREATE INDEX IF NOT EXISTS influencer_shop_invites_mail_status_idx
  ON public.influencer_shop_invitations(influencer_id, email_status, created_at DESC);

CREATE OR REPLACE FUNCTION private.influencer_program_user_is_approved(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.influencer_applications a
      WHERE a.user_id = p_user AND a.status = 'verified'
    )
    OR EXISTS (
      SELECT 1 FROM public.influencer_ambassador_applications a
      WHERE a.user_id = p_user AND a.status = 'approved'
    )
  );
$function$;

REVOKE ALL ON FUNCTION private.influencer_program_user_is_approved(uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.influencer_ambassador_apply(
  p_tiktok_handle text,
  p_profile_url text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_handle text := trim(coalesce(p_tiktok_handle,''));
  v_url text := trim(coalesce(p_profile_url,''));
  v_status text;
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Connexion requise.';
  END IF;
  IF char_length(v_handle) < 2 OR char_length(v_handle) > 80 THEN
    RAISE EXCEPTION 'Identifiant TikTok invalide.';
  END IF;
  IF v_url !~* '^https://(www\.)?tiktok\.com/@[A-Za-z0-9._]+/?$' THEN
    RAISE EXCEPTION 'Lien de profil TikTok invalide.';
  END IF;

  SELECT status INTO v_status
  FROM public.influencer_ambassador_applications
  WHERE user_id = v_user
  FOR UPDATE;

  IF v_status = 'suspended' THEN
    RAISE EXCEPTION 'Cette candidature est suspendue. Contactez VAlex.';
  END IF;
  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'Votre candidature est déjà approuvée. Contactez VAlex pour modifier votre profil TikTok.';
  END IF;
  IF v_status = 'pending' THEN
    RAISE EXCEPTION 'Votre candidature est déjà en cours d’examen. Attendez la décision de VAlex.';
  END IF;

  INSERT INTO public.influencer_ambassador_applications(
    user_id,tiktok_handle,profile_url,status,review_note,
    reviewed_by,reviewed_at,updated_at
  )
  VALUES(v_user,v_handle,v_url,'pending',NULL,NULL,NULL,now())
  ON CONFLICT(user_id) DO UPDATE SET
    tiktok_handle = EXCLUDED.tiktok_handle,
    profile_url = EXCLUDED.profile_url,
    status = CASE
      WHEN public.influencer_ambassador_applications.status = 'approved' THEN 'approved'
      ELSE 'pending'
    END,
    review_note = NULL,
    reviewed_by = NULL,
    reviewed_at = NULL,
    updated_at = now()
  RETURNING id INTO v_id;

  INSERT INTO public.influencer_campaign_audit(actor,action,detail)
  VALUES(
    v_user,
    'ambassador_applied',
    jsonb_build_object('application_id',v_id,'tiktok_handle',v_handle)
  );

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_ambassador_review(
  p_application uuid,
  p_approved boolean,
  p_note text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_app public.influencer_ambassador_applications%rowtype;
  v_code text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Réservé à l’administration VAlex avec MFA.'
      USING errcode = '42501';
  END IF;

  SELECT * INTO v_app
  FROM public.influencer_ambassador_applications
  WHERE id = p_application
  FOR UPDATE;

  IF v_app.id IS NULL OR v_app.status NOT IN ('pending','rejected') THEN
    RAISE EXCEPTION 'Candidature introuvable ou non modifiable.';
  END IF;
  IF p_note IS NOT NULL AND length(p_note) > 1000 THEN
    RAISE EXCEPTION 'La note de décision est trop longue.';
  END IF;

  UPDATE public.influencer_ambassador_applications
  SET status = CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
      review_note = nullif(trim(p_note),''),
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  WHERE id = v_app.id;

  IF p_approved AND NOT EXISTS (
    SELECT 1 FROM public.influencer_referral_codes
    WHERE user_id = v_app.user_id
  ) THEN
    LOOP
      v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,10));
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.influencer_referral_codes WHERE code = v_code
      );
    END LOOP;
    INSERT INTO public.influencer_referral_codes(user_id,code)
    VALUES(v_app.user_id,v_code);
  END IF;

  INSERT INTO public.influencer_campaign_audit(actor,action,detail)
  VALUES(
    auth.uid(),
    'ambassador_reviewed',
    jsonb_build_object(
      'application_id',p_application,
      'approved',p_approved,
      'note',nullif(trim(p_note),'')
    )
  );

  RETURN CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END;
END;
$function$;

CREATE OR REPLACE FUNCTION private.influencer_shop_has_permission(
  p_shop uuid,
  p_permission text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.influencer_shop_access a
      WHERE a.shop_id = p_shop
        AND a.influencer_id = (SELECT auth.uid())
        AND a.status = 'active'
        AND p_permission = ANY(a.permissions)
        AND private.influencer_program_user_is_approved(a.influencer_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.seller_partner_agreements a
      JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
      WHERE a.shop_id = p_shop
        AND a.partner_id = (SELECT auth.uid())
        AND a.status = 'active'
        AND a.starts_at <= now()
        AND a.ends_at > now()
        AND a.permissions @> ARRAY[p_permission]::text[]
    );
$function$;

CREATE OR REPLACE FUNCTION public.influencer_shop_invite_create(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email,'')));
  v_token text;
  v_id uuid;
  v_expiry timestamptz := now() + interval '7 days';
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF NOT private.influencer_program_user_is_approved(v_user) THEN
    RAISE EXCEPTION 'La candidature Ambassadeur ou Influenceur doit être approuvée.';
  END IF;
  IF v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Adresse e-mail invalide.';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND lower(email) = v_email) THEN
    RAISE EXCEPTION 'Vous ne pouvez pas vous inviter vous-même.';
  END IF;

  PERFORM private.take_limit('influencer_shop_invite',5,interval '1 hour');

  UPDATE public.influencer_shop_invitations
  SET status = 'cancelled', updated_at = now()
  WHERE influencer_id = v_user
    AND email_normalized = v_email
    AND status = 'pending'
    AND expires_at > now();

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.influencer_shop_invitations(
    influencer_id,email_normalized,token_hash,expires_at
  )
  VALUES(
    v_user,v_email,
    encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
    v_expiry
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'invitation_id',v_id,
    'token',v_token,
    'expires_at',v_expiry,
    'email',v_email
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.influencer_shop_invitation_accept(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_email text;
  v_hash text;
  v_inv public.influencer_shop_invitations%rowtype;
  v_shop_count integer := 0;
  v_shop uuid;
  v_inv_count integer := 0;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous avec le compte e-mail invité.'; END IF;
  SELECT lower(email) INTO v_email
  FROM auth.users
  WHERE id = v_user AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirmez votre adresse e-mail avant d’accepter.'; END IF;
  IF p_token IS NULL OR length(trim(p_token)) < 40 THEN
    RAISE EXCEPTION 'Invitation invalide.';
  END IF;

  v_hash := encode(extensions.digest(convert_to(trim(p_token),'UTF8'),'sha256'),'hex');
  SELECT * INTO v_inv
  FROM public.influencer_shop_invitations
  WHERE token_hash = v_hash
  FOR UPDATE;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invitation introuvable.'; END IF;

  IF v_inv.status IN ('accepted','shop_created','authorized')
     AND v_inv.accepted_by = v_user THEN
    -- Reopening the same email link is safe and idempotent after acceptance.
    -- Never relink an invitation already associated with a shop.
    IF v_inv.status = 'accepted' THEN
      SELECT count(*),(array_agg(id ORDER BY created_at DESC))[1]
      INTO v_shop_count,v_shop
      FROM public.shops
      WHERE owner_id = v_user;

      SELECT count(*) INTO v_inv_count
      FROM public.influencer_shop_invitations
      WHERE accepted_by = v_user
        AND status IN ('accepted','shop_created','authorized');

      IF v_shop_count = 1 AND v_inv_count = 1 THEN
        UPDATE public.influencer_shop_invitations
        SET status = 'shop_created',shop_id = v_shop,updated_at = now()
        WHERE id = v_inv.id AND status = 'accepted' AND shop_id IS NULL;
      END IF;
    END IF;
    RETURN v_inv.id;
  END IF;

  IF v_inv.status <> 'pending' OR v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation expirée, annulée ou déjà utilisée.';
  END IF;
  IF v_inv.email_normalized <> v_email THEN
    RAISE EXCEPTION 'Connectez-vous avec l’adresse e-mail qui a reçu l’invitation.';
  END IF;

  UPDATE public.influencer_shop_invitations
  SET status = 'accepted',accepted_by = v_user,accepted_at = now(),updated_at = now()
  WHERE id = v_inv.id;

  SELECT count(*),(array_agg(id ORDER BY created_at DESC))[1]
  INTO v_shop_count,v_shop
  FROM public.shops
  WHERE owner_id = v_user;

  SELECT count(*) INTO v_inv_count
  FROM public.influencer_shop_invitations
  WHERE accepted_by = v_user
    AND status IN ('accepted','shop_created','authorized');

  IF v_shop_count = 1 AND v_inv_count = 1 THEN
    UPDATE public.influencer_shop_invitations
    SET status = 'shop_created',shop_id = v_shop,updated_at = now()
    WHERE id = v_inv.id;
  END IF;

  RETURN v_inv.id;
END;
$function$;


CREATE OR REPLACE FUNCTION public.influencer_shop_invitation_complete_setup(
  p_invitation_id uuid,
  p_shop_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.influencer_shop_invitations%rowtype;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  SELECT lower(email) INTO v_email
  FROM auth.users
  WHERE id = v_user AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirmez votre adresse e-mail.'; END IF;

  SELECT * INTO v_inv
  FROM public.influencer_shop_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF v_inv.id IS NULL OR v_inv.accepted_by <> v_user
     OR v_inv.email_normalized <> v_email THEN
    RAISE EXCEPTION 'Invitation acceptée introuvable pour ce compte.';
  END IF;

  IF v_inv.status = 'shop_created' THEN
    IF v_inv.shop_id = p_shop_id THEN RETURN true; END IF;
    RAISE EXCEPTION 'Cette invitation est déjà associée à une autre boutique.';
  END IF;

  -- The invitation must have been accepted before it expired.
  -- Creating the seller's shop may legitimately take longer.
  IF v_inv.status <> 'accepted'
     OR v_inv.accepted_at IS NULL
     OR v_inv.accepted_at > v_inv.expires_at THEN
    RAISE EXCEPTION 'Acceptez une invitation valide avant de créer ou associer votre boutique.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.shops
    WHERE id = p_shop_id AND owner_id = v_user
  ) THEN
    RAISE EXCEPTION 'La boutique ne vous appartient pas.';
  END IF;

  UPDATE public.influencer_shop_invitations
  SET status = 'shop_created',shop_id = p_shop_id,updated_at = now()
  WHERE id = v_inv.id;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_shop_request_access(
  p_invitation_id uuid,
  p_shop_id uuid,
  p_requested_access_level text DEFAULT 'publisher',
  p_requested_permissions text[] DEFAULT ARRAY[
    'products.read','products.create','products.update','media.manage','metrics.views'
  ]::text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_inv public.influencer_shop_invitations%rowtype;
  v_shop public.shops%rowtype;
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF NOT private.influencer_program_user_is_approved(v_user) THEN
    RAISE EXCEPTION 'La candidature Ambassadeur ou Influenceur doit être approuvée.';
  END IF;

  IF p_requested_access_level NOT IN ('publisher','manager','extended')
     OR p_requested_permissions IS NULL
     OR NOT ('products.read' = ANY(p_requested_permissions))
     OR NOT (p_requested_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     OR (p_requested_access_level = 'publisher'
         AND ('orders.read' = ANY(p_requested_permissions)
           OR 'shop.content.update' = ANY(p_requested_permissions)))
     OR (p_requested_access_level = 'manager'
         AND 'shop.content.update' = ANY(p_requested_permissions))
     OR ('orders.customer_name' = ANY(p_requested_permissions)
         AND NOT ('orders.read' = ANY(p_requested_permissions))) THEN
    RAISE EXCEPTION 'Autorisations demandées invalides.';
  END IF;

  SELECT * INTO v_inv
  FROM public.influencer_shop_invitations
  WHERE id = p_invitation_id AND influencer_id = v_user
  FOR UPDATE;

  IF v_inv.id IS NULL OR v_inv.status NOT IN ('accepted','shop_created') THEN
    RAISE EXCEPTION 'Invitation vendeur non acceptée.';
  END IF;

  SELECT * INTO v_shop
  FROM public.shops
  WHERE id = p_shop_id
  FOR UPDATE;

  IF v_shop.id IS NULL OR v_shop.owner_id IS DISTINCT FROM v_inv.accepted_by THEN
    RAISE EXCEPTION 'La boutique ne correspond pas au vendeur invité.';
  END IF;
  IF v_inv.status = 'shop_created' AND v_inv.shop_id IS NOT NULL AND v_inv.shop_id <> p_shop_id THEN
    RAISE EXCEPTION 'Cette invitation est déjà rattachée à une autre boutique.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_access_requests
    WHERE invitation_id = v_inv.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Une demande d’accès est déjà en attente.';
  END IF;

  INSERT INTO public.influencer_shop_access_requests(
    invitation_id,influencer_id,shop_id,seller_id,
    requested_access_level,requested_permissions
  )
  VALUES(
    v_inv.id,v_user,p_shop_id,v_shop.owner_id,
    p_requested_access_level,p_requested_permissions
  )
  RETURNING id INTO v_id;

  UPDATE public.influencer_shop_invitations
  SET status = 'shop_created',shop_id = p_shop_id,updated_at = now()
  WHERE id = v_inv.id;

  RETURN v_id;
END;
$function$;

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

  IF v_shop.id IS NULL THEN RAISE EXCEPTION 'Seul le propriétaire peut décider.'; END IF;

  IF NOT p_approve THEN
    UPDATE public.influencer_shop_access_requests
    SET status = 'rejected',
        decided_at = now(),
        decision_note = nullif(left(trim(coalesce(p_note,'')),1000),'')
    WHERE id = v_req.id;
    RETURN NULL;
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
     OR ('orders.customer_name' = ANY(p_permissions) AND NOT ('orders.read' = ANY(p_permissions))) THEN
    RAISE EXCEPTION 'Les droits accordés doivent être un sous-ensemble des droits demandés et du niveau choisi.';
  END IF;

  IF NOT private.influencer_program_user_is_approved(v_req.influencer_id) THEN
    RAISE EXCEPTION 'Le compte Ambassadeur ou Influenceur n’est plus approuvé.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_invitations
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
    SELECT 1 FROM public.influencer_shop_attributions a
    WHERE a.shop_id = v_req.shop_id
      AND (v_shop.launched_at IS NULL OR v_shop.launched_at + interval '12 months' > v_start)
  ) THEN
    RAISE EXCEPTION 'Cette boutique est déjà liée à un influenceur pour sa période de commission.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.referral_attributions r
    WHERE r.shop_id = v_req.shop_id AND r.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cette boutique possède déjà une attribution de parrainage existante.';
  END IF;

  SELECT seller_commission_rate_bps,seller_commission_term_days
  INTO v_rate,v_term
  FROM public.influencer_program_config
  WHERE singleton = true;

  v_rate := coalesce(v_rate,500);
  v_term := coalesce(v_term,365);
  IF v_rate <> 500 OR v_term <> 365 THEN
    RAISE EXCEPTION 'La configuration contractuelle du programme est invalide.';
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
  SET status = 'approved',decided_at = now(),
      decision_note = nullif(left(trim(coalesce(p_note,'')),1000),'')
  WHERE id = v_req.id;

  UPDATE public.influencer_shop_invitations
  SET status = 'authorized',shop_id = v_req.shop_id,updated_at = now()
  WHERE id = v_req.invitation_id;

  RETURN v_access;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF NOT private.influencer_program_user_is_approved(v_user) THEN
    RAISE EXCEPTION 'Espace réservé aux ambassadeurs et influenceurs approuvés.';
  END IF;

  SELECT jsonb_build_object(
    'client_referrals',(
      SELECT count(*) FROM public.influencer_client_attributions WHERE influencer_id = v_user
    ),
    'seller_invitations_sent',(
      SELECT count(*) FROM public.influencer_shop_invitations WHERE influencer_id = v_user
    ),
    'seller_invitations_pending',(
      SELECT count(*) FROM public.influencer_shop_invitations
      WHERE influencer_id = v_user AND status = 'pending' AND expires_at > now()
    ),
    'seller_shops_authorized',(
      SELECT count(*) FROM public.influencer_shop_access
      WHERE influencer_id = v_user AND status = 'active'
    ),
    'authorized_shops',(
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'shop_id',s.id,'shop_name',s.name,'shop_slug',s.slug,
        'access_level',a.access_level,'permissions',a.permissions,'granted_at',a.granted_at
      ) ORDER BY a.granted_at DESC),'[]'::jsonb)
      FROM public.influencer_shop_access a
      JOIN public.shops s ON s.id = a.shop_id
      WHERE a.influencer_id = v_user AND a.status = 'active'
    ),
    'attributed_orders',(
      SELECT count(*) FROM public.influencer_commissions WHERE influencer_id = v_user
    ),
    'views_visible',(
      SELECT coalesce(sum(p.views),0)
      FROM public.influencer_shop_access a
      JOIN public.products p ON p.shop_id = a.shop_id
      WHERE a.influencer_id = v_user AND a.status = 'active'
        AND 'metrics.views' = ANY(a.permissions)
    ),
    'commission_pending_cents',(
      SELECT coalesce(sum(amount_cents - reversed_cents - offset_cents),0)
      FROM public.influencer_commissions
      WHERE influencer_id = v_user AND status = 'pending'
    ),
    'commission_available_cents',(
      SELECT coalesce(sum(
        greatest(c.amount_cents-c.reversed_cents-c.offset_cents-coalesce(x.reserved,0),0)
      ),0)
      FROM public.influencer_commissions c
      LEFT JOIN LATERAL (
        SELECT sum(a.amount_cents) reserved
        FROM public.influencer_commission_payout_allocations a
        WHERE a.commission_id = c.id AND a.status IN ('reserved','paid')
      ) x ON true
      WHERE c.influencer_id = v_user AND c.status = 'available'
    ),
    'commission_withdrawn_cents',(
      SELECT coalesce(sum(amount_cents),0)
      FROM public.influencer_commission_payout_allocations
      WHERE influencer_id = v_user AND status = 'paid'
    ),
    'commission_withdrawal_pending_cents',(
      SELECT coalesce(sum(amount_cents),0)
      FROM public.influencer_commission_payout_allocations
      WHERE influencer_id = v_user AND status = 'reserved'
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_my_referral_code()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
  SELECT c.code
  FROM public.influencer_referral_codes c
  WHERE c.user_id = (SELECT auth.uid())
    AND c.active
    AND private.influencer_program_user_is_approved(c.user_id)
  LIMIT 1;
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
  JOIN public.shops s ON s.id = a.shop_id
  LEFT JOIN public.influencer_shop_attributions at
    ON at.shop_id = a.shop_id AND at.influencer_id = a.influencer_id
  WHERE a.influencer_id = (SELECT auth.uid())
    AND a.status = 'active'
    AND private.influencer_program_user_is_approved(a.influencer_id)
  ORDER BY a.granted_at DESC;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_client_invite_create(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email,'')));
  v_token text;
  v_id uuid;
  v_expiry timestamptz := now() + interval '7 days';
  v_code text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF NOT private.influencer_program_user_is_approved(v_user) THEN
    RAISE EXCEPTION 'Candidature Ambassadeur ou Influenceur non approuvée.';
  END IF;
  IF v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Adresse e-mail invalide.';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND lower(email) = v_email) THEN
    RAISE EXCEPTION 'Vous ne pouvez pas vous inviter vous-même.';
  END IF;

  SELECT code INTO v_code
  FROM public.influencer_referral_codes
  WHERE user_id = v_user AND active;

  IF v_code IS NULL THEN RAISE EXCEPTION 'Code de parrainage indisponible.'; END IF;

  PERFORM private.take_limit('influencer_client_invite',10,interval '1 hour');

  UPDATE public.influencer_client_invitations
  SET status = 'cancelled',updated_at = now()
  WHERE influencer_id = v_user
    AND email_normalized = v_email
    AND status = 'pending'
    AND expires_at > now();

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.influencer_client_invitations(
    influencer_id,email_normalized,token_hash,expires_at
  )
  VALUES(
    v_user,v_email,
    encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
    v_expiry
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'invitation_id',v_id,'token',v_token,'email',v_email,'expires_at',v_expiry
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_client_referral_attach(
  p_code text,
  p_source text DEFAULT 'share_link'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_client uuid := auth.uid();
  v_influencer uuid;
  v_code text := upper(trim(coalesce(p_code,'')));
  v_created timestamptz;
  v_existing public.influencer_client_attributions%rowtype;
  v_id uuid;
BEGIN
  IF v_client IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour enregistrer le parrainage.';
  END IF;
  IF v_code !~ '^[A-Z0-9]{8,16}$' THEN RAISE EXCEPTION 'Code influenceur invalide.'; END IF;
  IF p_source NOT IN ('share_link','manual_code','email_invitation') THEN
    RAISE EXCEPTION 'Source de parrainage invalide.';
  END IF;

  SELECT created_at INTO v_created FROM auth.users WHERE id = v_client;
  IF v_created IS NULL OR v_created < now() - interval '7 days' THEN
    RAISE EXCEPTION 'Le parrainage doit être rattaché pendant les 7 jours suivant la création du compte.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_client AND role = 'buyer' AND NOT is_blocked
  ) THEN
    RAISE EXCEPTION 'Ce parcours est réservé aux nouveaux comptes clients.';
  END IF;

  SELECT c.user_id INTO v_influencer
  FROM public.influencer_referral_codes c
  WHERE c.code = v_code
    AND c.active
    AND private.influencer_program_user_is_approved(c.user_id);

  IF v_influencer IS NULL THEN RAISE EXCEPTION 'Code influenceur invalide ou inactif.'; END IF;
  IF v_influencer = v_client THEN RAISE EXCEPTION 'Vous ne pouvez pas utiliser votre propre code.'; END IF;

  SELECT * INTO v_existing
  FROM public.influencer_client_attributions
  WHERE client_user_id = v_client
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.influencer_id = v_influencer THEN RETURN v_existing.id; END IF;
    RAISE EXCEPTION 'Ce compte est déjà rattaché à un parrain.';
  END IF;

  INSERT INTO public.influencer_client_attributions(
    influencer_id,client_user_id,referral_code,source
  )
  VALUES(v_influencer,v_client,v_code,p_source)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_seller_pending_requests()
RETURNS TABLE(
  request_id uuid,
  shop_id uuid,
  shop_name text,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  requested_access_level text,
  requested_permissions text[],
  requested_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    r.id,
    r.shop_id,
    s.name,
    r.influencer_id,
    coalesce(app.public_name, 'Ambassadeur ' || amb.tiktok_handle),
    app.bio,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'platform',sa.platform,
        'handle',sa.handle,
        'profile_url',sa.profile_url,
        'follower_count',sa.follower_count,
        'verification_status',sa.verification_status
      ) ORDER BY sa.platform)
      FROM public.influencer_social_accounts sa
      WHERE sa.user_id = r.influencer_id
    ),'[]'::jsonb)
    ||
    CASE
      WHEN amb.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.influencer_social_accounts sa
        WHERE sa.user_id = r.influencer_id AND sa.platform = 'tiktok'
      ) THEN jsonb_build_array(jsonb_build_object(
        'platform','tiktok',
        'handle',amb.tiktok_handle,
        'profile_url',amb.profile_url,
        'follower_count',NULL,
        'verification_status',amb.status
      ))
      ELSE '[]'::jsonb
    END,
    r.requested_access_level,
    r.requested_permissions,
    r.created_at
  FROM public.influencer_shop_access_requests r
  JOIN public.shops s ON s.id = r.shop_id AND s.owner_id = (SELECT auth.uid())
  LEFT JOIN public.influencer_applications app
    ON app.user_id = r.influencer_id
  LEFT JOIN public.influencer_ambassador_applications amb
    ON amb.user_id = r.influencer_id
  WHERE r.seller_id = (SELECT auth.uid())
    AND r.status = 'pending'
  ORDER BY r.created_at DESC;
END;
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
  IF NOT EXISTS (
    SELECT 1 FROM public.shops
    WHERE id = p_shop_id AND owner_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Seul le propriétaire peut consulter les accès de cette boutique.';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.influencer_id,
    coalesce(app.public_name, 'Ambassadeur ' || amb.tiktok_handle),
    app.bio,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'platform',sa.platform,
        'handle',sa.handle,
        'profile_url',sa.profile_url,
        'follower_count',sa.follower_count,
        'verification_status',sa.verification_status
      ) ORDER BY sa.platform)
      FROM public.influencer_social_accounts sa
      WHERE sa.user_id = a.influencer_id
    ),'[]'::jsonb)
    ||
    CASE
      WHEN amb.user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.influencer_social_accounts sa
        WHERE sa.user_id = a.influencer_id AND sa.platform = 'tiktok'
      ) THEN jsonb_build_array(jsonb_build_object(
        'platform','tiktok',
        'handle',amb.tiktok_handle,
        'profile_url',amb.profile_url,
        'follower_count',NULL,
        'verification_status','approved'
      ))
      ELSE '[]'::jsonb
    END,
    a.access_level,
    a.permissions,
    a.granted_at,
    at.commission_rate_bps,
    CASE WHEN s.launched_at IS NOT NULL THEN s.launched_at + interval '12 months' ELSE NULL END,
    a.status
  FROM public.influencer_shop_access a
  JOIN public.shops s ON s.id = a.shop_id
  LEFT JOIN public.influencer_applications app
    ON app.user_id = a.influencer_id AND app.status = 'verified'
  LEFT JOIN public.influencer_ambassador_applications amb
    ON amb.user_id = a.influencer_id
  LEFT JOIN public.influencer_shop_attributions at
    ON at.shop_id = a.shop_id AND at.influencer_id = a.influencer_id
  WHERE a.shop_id = p_shop_id
  ORDER BY a.granted_at DESC;
END;
$function$;

DROP POLICY IF EXISTS influencer_code_owner_read ON public.influencer_referral_codes;
CREATE POLICY influencer_code_owner_read ON public.influencer_referral_codes
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND active
  AND (
    EXISTS (
      SELECT 1 FROM public.influencer_applications a
      WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'verified'
    )
    OR EXISTS (
      SELECT 1 FROM public.influencer_ambassador_applications a
      WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'approved'
    )
  )
);

COMMENT ON TABLE public.influencer_ambassador_applications IS
  'Candidatures ambassadeurs VAlex. Un ambassadeur approuvé peut inviter une boutique; les accès restent conditionnés au consentement explicite du propriétaire.';
