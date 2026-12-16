-- End-to-end ambassador workflow smoke test.
-- Runs only in the disposable PostgreSQL service used by CI.

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid;
$function$;

-- The real production helper additionally checks AAL2 and session revocation.
-- This fixture stub preserves the role + AAL2 boundary for the isolated workflow test.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role IN ('admin','owner')
      AND NOT p.is_blocked
  ) AND current_setting('request.jwt.claim.aal', true) = 'aal2';
$function$;

INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
  ('10000000-0000-4000-8000-000000000001','ambassador-ci@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000002','seller-ci@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000003','admin-ci@example.invalid',now())
ON CONFLICT(id) DO NOTHING;

INSERT INTO public.profiles(id,first_name,last_name,role,is_blocked) VALUES
  ('10000000-0000-4000-8000-000000000001','Test','Ambassador','buyer',false),
  ('10000000-0000-4000-8000-000000000002','Test','Seller','seller',false),
  ('10000000-0000-4000-8000-000000000003','Test','Admin','admin',false)
ON CONFLICT(id) DO UPDATE SET role=excluded.role,is_blocked=excluded.is_blocked;

DO $smoke$
DECLARE
  v_ambassador uuid := '10000000-0000-4000-8000-000000000001';
  v_seller uuid := '10000000-0000-4000-8000-000000000002';
  v_admin uuid := '10000000-0000-4000-8000-000000000003';
  v_shop uuid := '20000000-0000-4000-8000-000000000001';
  v_application uuid;
  v_invitation jsonb;
  v_invitation_id uuid;
  v_token text;
  v_access_request uuid;
  v_access_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  PERFORM set_config('request.jwt.claim.aal','aal1',true);

  v_application := public.influencer_ambassador_apply(
    'ambassador_ci',
    'https://www.tiktok.com/@ambassador_ci'
  );

  IF (SELECT status FROM public.influencer_ambassador_applications WHERE id=v_application) <> 'pending' THEN
    RAISE EXCEPTION 'Nouvelle candidature ambassadeur non placée en attente.';
  END IF;

  BEGIN
    PERFORM public.influencer_shop_invite_create('seller-ci@example.invalid');
    RAISE EXCEPTION 'Une candidature non approuvée a pu créer une invitation.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une candidature non approuvée a pu créer une invitation.' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub',v_admin::text,true);
  PERFORM set_config('request.jwt.claim.aal','aal2',true);
  IF public.influencer_ambassador_review(v_application,true,'Approbation CI') <> 'approved' THEN
    RAISE EXCEPTION 'La décision admin n’a pas approuvé la candidature.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_referral_codes
    WHERE user_id=v_ambassador AND active
  ) THEN
    RAISE EXCEPTION 'Le code ambassadeur n’a pas été créé.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  v_invitation := public.influencer_shop_invite_create('seller-ci@example.invalid');
  v_invitation_id := (v_invitation->>'invitation_id')::uuid;
  v_token := v_invitation->>'token';

  IF v_invitation_id IS NULL OR length(coalesce(v_token,'')) < 40 THEN
    RAISE EXCEPTION 'Le serveur n’a pas créé une invitation personnelle valide.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
  v_invitation_id := public.influencer_shop_invitation_accept(v_token);

  IF (SELECT status FROM public.influencer_shop_invitations WHERE id=v_invitation_id) <> 'accepted' THEN
    RAISE EXCEPTION 'Le propriétaire n’a pas accepté l’invitation.';
  END IF;

  -- Simulate a seller who accepts in time but creates the shop after the link expiry.
  UPDATE public.influencer_shop_invitations
  SET accepted_at = now() - interval '8 days',
      expires_at = now() - interval '7 days'
  WHERE id=v_invitation_id;

  INSERT INTO public.shops(id,owner_id,name)
  VALUES(v_shop,v_seller,'Boutique CI')
  ON CONFLICT(id) DO NOTHING;

  IF NOT public.influencer_shop_invitation_complete_setup(v_invitation_id,v_shop) THEN
    RAISE EXCEPTION 'L’association de la boutique n’a pas été confirmée.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE shop_id=v_shop AND influencer_id=v_ambassador AND status='active'
  ) THEN
    RAISE EXCEPTION 'L’acceptation ou l’association a ouvert un accès sans consentement du propriétaire.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  v_access_request := public.influencer_shop_request_access(
    v_invitation_id,
    v_shop,
    'publisher',
    ARRAY['products.read','products.create']::text[]
  );

  IF (SELECT status FROM public.influencer_shop_access_requests WHERE id=v_access_request) <> 'pending' THEN
    RAISE EXCEPTION 'La demande d’accès n’est pas en attente.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE shop_id=v_shop AND influencer_id=v_ambassador AND status='active'
  ) THEN
    RAISE EXCEPTION 'La demande d’accès a ouvert des droits avant la décision du propriétaire.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
  v_access_id := public.influencer_shop_access_decide(
    v_access_request,
    true,
    'publisher',
    ARRAY['products.read']::text[],
    'Accès réduit et accordé pendant le test CI'
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE id=v_access_id AND shop_id=v_shop AND influencer_id=v_ambassador
      AND status='active' AND permissions=ARRAY['products.read']::text[]
  ) THEN
    RAISE EXCEPTION 'Les autorisations décidées par le propriétaire ne correspondent pas.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  IF NOT private.influencer_shop_has_permission(v_shop,'products.read') THEN
    RAISE EXCEPTION 'Le droit approuvé n’est pas reconnu par le moteur de permission.';
  END IF;

  UPDATE public.influencer_ambassador_applications
  SET status='suspended',updated_at=now()
  WHERE user_id=v_ambassador;

  IF private.influencer_shop_has_permission(v_shop,'products.read') THEN
    RAISE EXCEPTION 'Un ambassadeur suspendu conserve un droit de boutique.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_seller_access_list(v_shop)
    WHERE access_id=v_access_id AND access_status='active'
  ) THEN
    RAISE EXCEPTION 'Le propriétaire a perdu la visibilité de son historique d’accès.';
  END IF;
END;
$smoke$;

SELECT
  'ambassador_end_to_end' AS smoke_test,
  'passed' AS result;
