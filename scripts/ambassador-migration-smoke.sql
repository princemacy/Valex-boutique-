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
  ('10000000-0000-4000-8000-000000000003','admin-ci@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000004','ambassador-v2-ci@example.invalid',now()),
  ('10000000-0000-4000-8000-000000000005','ambassador-share-ci@example.invalid',now())
ON CONFLICT(id) DO NOTHING;

INSERT INTO public.profiles(id,first_name,last_name,role,is_blocked) VALUES
  ('10000000-0000-4000-8000-000000000001','Test','Ambassador','buyer',false),
  ('10000000-0000-4000-8000-000000000002','Test','Seller','seller',false),
  ('10000000-0000-4000-8000-000000000003','Test','Admin','admin',false),
  ('10000000-0000-4000-8000-000000000004','Test','Ambassador V2','buyer',false),
  ('10000000-0000-4000-8000-000000000005','Test','Ambassador Share','buyer',false)
ON CONFLICT(id) DO UPDATE SET role=excluded.role,is_blocked=excluded.is_blocked;

DO $ambassador_v2$
DECLARE
  v_user uuid := '10000000-0000-4000-8000-000000000004';
  v_application uuid;
  v_payload jsonb := jsonb_build_object(
    'full_name','Test Ambassador',
    'phone','+509 3700 0000',
    'country','Haïti',
    'city','Cap-Haïtien',
    'activity_category','gaming',
    'platform','instagram',
    'handle','valex_test',
    'profile_url','https://www.instagram.com/valex_test/?igsh=MTF4Y2Qx&ref=profile_share',
    'follower_count',1250,
    'content_description','Je publie des vidéos de jeux, des conseils et des présentations de produits.',
    'collaboration_goal','Je souhaite présenter les produits VAlex à ma communauté et générer des visites qualifiées.',
    'promotion_methods',jsonb_build_array('videos','stories'),
    'shop_search_status','not_yet',
    'shop_interest_name','',
    'preferred_shop_categories',jsonb_build_array('tech','autre'),
    'product_interests','Téléphones, accessoires et petits équipements électroniques.',
    'store_content_plan','Je publierai des démonstrations courtes, des présentations de produits, des comparaisons honnêtes et des stories qui orientent vers les boutiques partenaires.',
    'posting_frequency','weekly_1_2',
    'primary_partnership_objective','shop_visits',
    'partnership_objectives',jsonb_build_array('shop_visits'),
    'truthful_information',true,
    'partnership_rules_accepted',true,
    'partnership_rules_version','2026-12-18-v2'
  );
BEGIN
  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  v_application := public.influencer_ambassador_apply_v2(v_payload);

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_ambassador_applications
    WHERE id=v_application AND status='pending'
      AND tiktok_handle IS NULL AND profile_url IS NULL
      AND application_data->>'platform'='instagram'
      AND application_data->>'account_email'='ambassador-v2-ci@example.invalid'
      AND application_data->>'handle'='valex_test'
      AND application_data->>'profile_url'='https://www.instagram.com/valex_test/'
      AND application_data->'preferred_shop_categories'=jsonb_build_array('tech','autre')
      AND application_data->>'store_content_plan' LIKE 'Je publierai des démonstrations%'
      AND application_data->>'shop_search_status'='not_yet'
      AND application_data->>'primary_partnership_objective'='shop_visits'
      AND application_data->>'posting_frequency'='weekly_1_2'
      AND application_data->>'partnership_rules_accepted'='true'
      AND application_data->>'partnership_rules_version'='2026-12-18-v2'
      AND approval_email_status='not_sent'
  ) THEN
    RAISE EXCEPTION 'La candidature Ambassadeur v2 ou ses nouvelles réponses structurées sont incorrectes.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM private.influencer_ambassador_terms_acceptances
    WHERE application_id=v_application
      AND user_id=v_user
      AND terms_version='2026-12-18-v2'
      AND jsonb_array_length(terms_snapshot)=14
      AND accepted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'L’acceptation versionnée des règles de partenariat n’a pas été conservée.';
  END IF;

  IF has_table_privilege('authenticated','private.influencer_ambassador_terms_acceptances','SELECT') THEN
    RAISE EXCEPTION 'Un candidat peut lire directement les preuves privées d’acceptation.';
  END IF;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(v_payload || jsonb_build_object('truthful_information',false));
    RAISE EXCEPTION 'Une candidature sans attestation de véracité a été acceptée.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une candidature sans attestation de véracité a été acceptée.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(v_payload || jsonb_build_object('partnership_rules_accepted',false));
    RAISE EXCEPTION 'Une candidature sans acceptation des règles a été acceptée.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une candidature sans acceptation des règles a été acceptée.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(v_payload || jsonb_build_object('partnership_rules_version','ancienne-version'));
    RAISE EXCEPTION 'Une ancienne version des règles a été acceptée.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une ancienne version des règles a été acceptée.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(v_payload || jsonb_build_object('preferred_shop_categories','[]'::jsonb));
    RAISE EXCEPTION 'Une candidature sans catégorie de boutique a été acceptée.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une candidature sans catégorie de boutique a été acceptée.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(
      v_payload || jsonb_build_object('preferred_shop_categories',jsonb_build_array('all','mode'))
    );
    RAISE EXCEPTION 'Une sélection « toutes catégories » combinée à d’autres choix a été acceptée.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Une sélection « toutes catégories » combinée à d’autres choix a été acceptée.' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM public.influencer_ambassador_apply_v2(
      v_payload || jsonb_build_object('store_content_plan','Trop court')
    );
    RAISE EXCEPTION 'Un plan de publication trop court a été accepté.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Un plan de publication trop court a été accepté.' THEN RAISE; END IF;
  END;

END;
$ambassador_v2$;

-- Test a second platform with tracking parameters copied by TikTok's profile-share flow.
DO $ambassador_share_link$
DECLARE
  v_user uuid := '10000000-0000-4000-8000-000000000005';
  v_payload jsonb;
  v_application uuid;
BEGIN
  SELECT application_data INTO v_payload
  FROM public.influencer_ambassador_applications
  WHERE user_id='10000000-0000-4000-8000-000000000004';
  v_payload := v_payload || jsonb_build_object(
    'platform','tiktok',
    'handle','valex_test_tiktok',
    'profile_url','https://www.tiktok.com/@valex_test_tiktok?is_from_webapp=1&sender_device=pc'
  );

  PERFORM set_config('request.jwt.claim.sub',v_user::text,true);
  v_application := public.influencer_ambassador_apply_v2(v_payload);

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_ambassador_applications
    WHERE id=v_application AND status='pending'
      AND application_data->>'platform'='tiktok'
      AND application_data->>'profile_url'='https://www.tiktok.com/@valex_test_tiktok'
  ) THEN
    RAISE EXCEPTION 'Un lien de profil TikTok valide avec paramètres de partage a été rejeté ou mal normalisé.';
  END IF;
END;
$ambassador_share_link$;

DO $ambassador_ai$
DECLARE
  v_application uuid;
  v_acceptance_id bigint;
  v_status text;
BEGIN
  SELECT id INTO v_application
  FROM public.influencer_ambassador_applications
  WHERE application_data->>'handle'='valex_test';

  IF v_application IS NULL THEN
    RAISE EXCEPTION 'La candidature de test pour la vérification IA est absente.';
  END IF;

  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  BEGIN
    PERFORM public.influencer_ambassador_ai_review_save(
      v_application,'processing',NULL,'test',NULL,'[]'::jsonb,NULL,NULL
    );
    RAISE EXCEPTION 'Un compte authentifié a pu écrire dans le dossier privé IA.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claim.role','service_role',true);
  v_status := public.influencer_ambassador_ai_review_save(
    v_application,'processing',NULL,'Vérification en cours.','test isolé CI','[]'::jsonb,'ci','ci-model'
  );
  IF v_status <> 'processing' THEN
    RAISE EXCEPTION 'Le verrou de première vérification est incorrect : %',v_status;
  END IF;

  v_status := public.influencer_ambassador_ai_review_save(
    v_application,'processing',NULL,'Vérification en cours.','test isolé CI','[]'::jsonb,'ci','ci-model'
  );
  IF v_status <> 'busy' THEN
    RAISE EXCEPTION 'La deuxième demande n’a pas été bloquée : %',v_status;
  END IF;

  v_status := public.influencer_ambassador_ai_review_save(
    v_application,'approved',0.97,
    'Le profil public déclaré est confirmé.',
    'Preuve exacte et cohérence vérifiée dans le test isolé.',
    jsonb_build_array(jsonb_build_object(
      'index',0,'title','Profil test','url','https://www.instagram.com/valex_test/','snippet','Profil correspondant.'
    )),
    'ci','ci-model'
  );
  IF v_status <> 'approved' THEN
    RAISE EXCEPTION 'La décision automatique favorable n’a pas été enregistrée : %',v_status;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_ambassador_applications
    WHERE id=v_application AND status='approved'
  ) THEN
    RAISE EXCEPTION 'La candidature n’a pas été approuvée côté application.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_referral_codes
    WHERE user_id=(SELECT user_id FROM public.influencer_ambassador_applications WHERE id=v_application)
      AND active
  ) THEN
    RAISE EXCEPTION 'Le code Ambassadeur n’a pas été créé lors de l’approbation.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM private.influencer_ambassador_ai_reviews
    WHERE application_id=v_application AND status='approved' AND confidence=0.97
  ) THEN
    RAISE EXCEPTION 'Le résultat et les preuves internes de la vérification n’ont pas été conservés.';
  END IF;

  SELECT id INTO v_acceptance_id
  FROM private.influencer_ambassador_terms_acceptances
  WHERE application_id=v_application
  ORDER BY accepted_at DESC
  LIMIT 1;

  BEGIN
    UPDATE private.influencer_ambassador_terms_acceptances
    SET terms_snapshot = terms_snapshot || jsonb_build_array('modification interdite')
    WHERE id=v_acceptance_id;
    RAISE EXCEPTION 'La preuve d’acceptation des règles a pu être modifiée.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    DELETE FROM private.influencer_ambassador_terms_acceptances
    WHERE id=v_acceptance_id;
    RAISE EXCEPTION 'La preuve d’acceptation des règles a pu être supprimée.';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$ambassador_ai$;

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
  v_primary_access_id uuid;
  v_rate_shop uuid;
  v_rate_invitation uuid;
  v_rate_request uuid;
  v_rate integer;
  v_rate_index integer;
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

  -- Hors plage: le vendeur ne peut ni descendre sous 2 %, ni dépasser 25 %.
  BEGIN
    PERFORM public.influencer_shop_access_decide(
      v_access_request,true,'publisher',ARRAY['products.read']::text[],199,'Taux invalide CI'
    );
    RAISE EXCEPTION 'Un taux inférieur à 2 %% a été accepté.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Un taux inférieur à 2 %% a été accepté.' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.influencer_shop_access_decide(
      v_access_request,true,'publisher',ARRAY['products.read']::text[],2501,'Taux invalide CI'
    );
    RAISE EXCEPTION 'Un taux supérieur à 25 %% a été accepté.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Un taux supérieur à 25 %% a été accepté.' THEN RAISE; END IF;
  END;

  -- Valeur libre au centième: 17,25 % doit être conservé exactement.
  v_access_id := public.influencer_shop_access_decide(
    v_access_request,true,'publisher',ARRAY['products.read']::text[],1725,
    '17,25 %% choisi par le vendeur dans le test CI'
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE id=v_access_id AND shop_id=v_shop AND influencer_id=v_ambassador
      AND status='active' AND permissions=ARRAY['products.read']::text[]
  ) THEN
    RAISE EXCEPTION 'Les autorisations décidées par le propriétaire ne correspondent pas.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_attributions
    WHERE access_request_id=v_access_request
      AND shop_id=v_shop AND influencer_id=v_ambassador
      AND commission_rate_bps=1725
  ) THEN
    RAISE EXCEPTION 'Le taux de 17,25 %% choisi par le vendeur n’a pas été conservé.';
  END IF;
  v_primary_access_id := v_access_id;

  -- The owner can see the original request ceiling, increase within it, and reduce it again.
  PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
  IF NOT EXISTS (
    SELECT 1
    FROM public.influencer_seller_access_management_list(v_shop)
    WHERE access_id=v_primary_access_id
      AND permissions=ARRAY['products.read']::text[]
      AND requested_permissions @> ARRAY['products.read','products.create']::text[]
      AND access_status='active'
  ) THEN
    RAISE EXCEPTION 'La liste de gestion ne renvoie pas les droits initiaux demandés.';
  END IF;

  IF NOT public.influencer_shop_access_adjust(
    v_primary_access_id,'publisher',
    ARRAY['products.read','products.create']::text[],
    'Augmentation des droits autorisés en test CI'
  ) THEN
    RAISE EXCEPTION 'L’augmentation des droits autorisés a échoué.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE id=v_primary_access_id
      AND permissions=ARRAY['products.read','products.create']::text[]
  ) THEN
    RAISE EXCEPTION 'Les nouveaux droits demandés n’ont pas été enregistrés.';
  END IF;

  IF NOT public.influencer_shop_access_adjust(
    v_primary_access_id,'publisher',
    ARRAY['products.read']::text[],
    'Réduction des droits en test CI'
  ) THEN
    RAISE EXCEPTION 'La réduction des droits n’a pas été enregistrée.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE id=v_primary_access_id
      AND permissions=ARRAY['products.read']::text[]
  ) THEN
    RAISE EXCEPTION 'La réduction des droits n’a pas été appliquée.';
  END IF;

  BEGIN
    PERFORM public.influencer_shop_access_adjust(
      v_primary_access_id,'publisher',
      ARRAY['products.read','products.delete']::text[],
      'Un droit non demandé ne doit pas être accepté'
    );
    RAISE EXCEPTION 'Un droit non demandé a été accepté.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Un droit non demandé a été accepté.' THEN RAISE; END IF;
  END;
  IF EXISTS (
    SELECT 1 FROM public.influencer_shop_access
    WHERE id=v_primary_access_id
      AND permissions @> ARRAY['products.delete']::text[]
  ) THEN
    RAISE EXCEPTION 'Un droit non demandé est resté actif.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  BEGIN
    PERFORM * FROM public.influencer_seller_access_management_list(v_shop);
    RAISE EXCEPTION 'Un partenaire a consulté la gestion privée du propriétaire.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Un partenaire a consulté la gestion privée du propriétaire.' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  IF NOT private.influencer_shop_has_permission(v_shop,'products.read') THEN
    RAISE EXCEPTION 'Le droit approuvé n’est pas reconnu par le moteur de permission.';
  END IF;

  -- The exact lower and upper boundaries are also valid seller choices.
  FOR v_rate_index IN 1..2 LOOP
    IF v_rate_index=1 THEN
      v_rate:=200;
      v_rate_shop:='20000000-0000-4000-8000-000000000002';
      v_rate_invitation:='30000000-0000-4000-8000-000000000002';
    ELSE
      v_rate:=2500;
      v_rate_shop:='20000000-0000-4000-8000-000000000003';
      v_rate_invitation:='30000000-0000-4000-8000-000000000003';
    END IF;

    INSERT INTO public.shops(id,owner_id,name)
    VALUES(v_rate_shop,v_seller,'Boutique taux '||v_rate::text)
    ON CONFLICT(id) DO NOTHING;

    INSERT INTO public.influencer_shop_invitations(
      id,influencer_id,email_normalized,token_hash,status,expires_at,
      accepted_by,accepted_at,shop_id
    ) VALUES(
      v_rate_invitation,v_ambassador,'seller-ci@example.invalid',
      repeat(CASE WHEN v_rate=200 THEN 'a' ELSE 'b' END,64),
      'shop_created',now()+interval '7 days',v_seller,now(),v_rate_shop
    );

    PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
    v_rate_request:=public.influencer_shop_request_access(
      v_rate_invitation,v_rate_shop,'publisher',ARRAY['products.read']::text[]
    );

    PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
    v_access_id:=public.influencer_shop_access_decide(
      v_rate_request,true,'publisher',ARRAY['products.read']::text[],v_rate,
      'Borne du taux choisie par le vendeur dans le test CI'
    );

    IF NOT EXISTS (
      SELECT 1 FROM public.influencer_shop_attributions
      WHERE access_request_id=v_rate_request
        AND shop_id=v_rate_shop AND influencer_id=v_ambassador
        AND commission_rate_bps=v_rate
    ) THEN
      RAISE EXCEPTION 'La borne % bps n’a pas été conservée.',v_rate;
    END IF;
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub',v_ambassador::text,true);
  UPDATE public.influencer_ambassador_applications
  SET status='suspended',updated_at=now()
  WHERE user_id=v_ambassador;

  IF private.influencer_shop_has_permission(v_shop,'products.read') THEN
    RAISE EXCEPTION 'Un ambassadeur suspendu conserve un droit de boutique.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_seller::text,true);
  v_access_id := v_primary_access_id;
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
