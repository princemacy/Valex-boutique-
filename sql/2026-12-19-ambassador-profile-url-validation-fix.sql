-- Correct Ambassador profile URL validation: accept public profile links
-- with platform subdomains and tracking parameters, while checking host/path/handle.
CREATE OR REPLACE FUNCTION public.influencer_ambassador_apply_v2(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_full_name text := trim(coalesce(p_payload->>'full_name',''));
  v_phone text := trim(coalesce(p_payload->>'phone',''));
  v_country text := trim(coalesce(p_payload->>'country',''));
  v_city text := trim(coalesce(p_payload->>'city',''));
  v_category text := trim(coalesce(p_payload->>'activity_category',''));
  v_platform text := lower(trim(coalesce(p_payload->>'platform','')));
  v_handle text := trim(leading '@' from trim(coalesce(p_payload->>'handle','')));
  v_url text := trim(coalesce(p_payload->>'profile_url',''));
  v_url_host text;
  v_url_path text;
  v_url_query text;
  v_profile_handle text;
  v_followers bigint;
  v_followers_text text := trim(coalesce(p_payload->>'follower_count',''));
  v_description text := trim(coalesce(p_payload->>'content_description',''));
  v_goal text := trim(coalesce(p_payload->>'collaboration_goal',''));
  v_methods jsonb := p_payload->'promotion_methods';
  v_shop_categories jsonb := p_payload->'preferred_shop_categories';
  v_objectives jsonb := p_payload->'partnership_objectives';
  v_shop_search_status text := lower(trim(coalesce(p_payload->>'shop_search_status','')));
  v_shop_interest_name text := trim(coalesce(p_payload->>'shop_interest_name',''));
  v_primary_objective text := lower(trim(coalesce(p_payload->>'primary_partnership_objective','')));
  v_product_interests text := trim(coalesce(p_payload->>'product_interests',''));
  v_store_content_plan text := trim(coalesce(p_payload->>'store_content_plan',''));
  v_posting_frequency text := lower(trim(coalesce(p_payload->>'posting_frequency','')));
  v_truthful boolean := coalesce((p_payload->>'truthful_information')::boolean,false);
  v_rules_accepted boolean := coalesce((p_payload->>'partnership_rules_accepted')::boolean,false);
  v_rules_version text := trim(coalesce(p_payload->>'partnership_rules_version',''));
  v_current_rules_version constant text := '2026-12-18-v2';
  v_rules_accepted_at timestamptz := now();
  v_rules_snapshot constant jsonb := jsonb_build_array(
    'Informations exactes : fournir des renseignements sincères, un profil social réel et des coordonnées valides. Ne pas gonfler artificiellement ses statistiques et signaler toute modification importante.',
    'Pas de boutique obligatoire à ce stade : les catégories sélectionnées expriment vos préférences uniquement. Elles ne constituent ni un partenariat conclu, ni une autorisation de publier pour une boutique.',
    'Accord préalable du vendeur : ne présenter une boutique comme partenaire et ne publier au nom d’une boutique qu’après son accord explicite et après avoir reçu les autorisations correspondantes dans VAlex.',
    'Produits et offres véridiques : reprendre les prix, caractéristiques, disponibilités et conditions confirmés par le vendeur. Ne jamais inventer une réduction, une garantie, une performance, un avis ou une promesse de résultat.',
    'Avis honnêtes : ne pas publier de faux témoignage ni prétendre avoir utilisé un produit si ce n’est pas le cas. Distinguer une expérience personnelle d’une simple présentation commerciale.',
    'Transparence du partenariat : signaler clairement à l’audience les contenus sponsorisés, les liens affiliés et la possibilité de toucher une commission, conformément aux règles du réseau social concerné.',
    'Respect des lois et des plateformes : respecter les lois applicables, les règles des réseaux sociaux, les droits d’auteur, les marques et la vie privée. Ne pas promouvoir de produits interdits ou non autorisés.',
    'Contenu responsable : ne pas publier de contenu trompeur, frauduleux, haineux, harcelant, diffamatoire, discriminatoire ou illicite, ni utiliser des méthodes de spam.',
    'Aucune manipulation : ne pas acheter de faux abonnés ou interactions, fabriquer des commandes, s’auto-attribuer artificiellement des ventes, détourner des codes ou liens, ni manipuler le suivi des commissions.',
    'Confidentialité des clients et vendeurs : ne pas copier, partager, vendre ou utiliser les informations privées des clients, des commandes ou des boutiques en dehors des autorisations accordées.',
    'Sécurité des accès : garder ses identifiants et liens d’invitation confidentiels, ne pas partager son compte et signaler rapidement toute utilisation suspecte ou compromission.',
    'Commissions : le vendeur choisit le taux de chaque boutique entre 2 % et 25 % et doit le présenter avant l’autorisation. Les commissions sont calculées sur les ventes effectivement payées, après réductions et hors frais de livraison. Les commandes annulées ou remboursées ne génèrent aucune commission. Aucun revenu n’est garanti.',
    'Autonomie des vendeurs : chaque propriétaire reste libre d’accepter ou de refuser une collaboration, de limiter les autorisations et de les retirer. L’approbation VAlex ne donne automatiquement accès à aucune boutique.',
    'Contrôle du programme : VAlex peut demander des précisions, différer une décision ou suspendre/retirer l’accès au programme en cas d’informations fausses, de fraude, d’abus ou de non-respect des présentes règles.'
  );
  v_status text;
  v_existing_application_data jsonb;
  v_id uuid;
  v_application_data jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Connexion requise.';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Informations de candidature invalides.';
  END IF;

  SELECT email, email_confirmed_at
    INTO v_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = v_user;

  IF coalesce(v_email,'') = '' OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmez une adresse e-mail valide dans votre compte avant de postuler.';
  END IF;
  IF char_length(v_full_name) < 2 OR char_length(v_full_name) > 160 THEN
    RAISE EXCEPTION 'Indiquez votre nom complet.';
  END IF;
  IF char_length(v_phone) < 7 OR char_length(v_phone) > 25 OR v_phone !~ '^[+0-9(). -]+$' THEN
    RAISE EXCEPTION 'Numéro de téléphone invalide.';
  END IF;
  IF char_length(v_country) < 2 OR char_length(v_country) > 80 THEN
    RAISE EXCEPTION 'Indiquez votre pays de résidence.';
  END IF;
  IF char_length(v_city) < 2 OR char_length(v_city) > 100 THEN
    RAISE EXCEPTION 'Indiquez votre ville ou commune.';
  END IF;
  IF v_category NOT IN ('mode','technologie','gaming','cuisine','musique','humour','sport','education','autre') THEN
    RAISE EXCEPTION 'Choisissez votre catégorie de contenu.';
  END IF;
  IF v_platform NOT IN ('tiktok','instagram','youtube','facebook','twitch','x') THEN
    RAISE EXCEPTION 'Choisissez une plateforme sociale prise en charge.';
  END IF;
  IF char_length(v_handle) < 1 OR char_length(v_handle) > 100 THEN
    RAISE EXCEPTION 'Identifiant du compte social invalide.';
  END IF;
  IF char_length(v_url) > 500 OR v_url !~* '^https://' THEN
    RAISE EXCEPTION 'Lien de profil invalide.';
  END IF;

  -- Parse host, path and query separately. [.] denotes a literal dot and
  -- avoids the double-escaping defect in the previous platform expressions.
  v_url_host := lower(coalesce(substring(v_url from '^https://([^/:?#]+)'), ''));
  v_url_path := coalesce(substring(v_url from '^https://[^/?#]+([^?#]*)'), '/');
  v_url_path := regexp_replace(v_url_path, '/+$', '');
  IF v_url_path = '' THEN v_url_path := '/'; END IF;
  v_url_query := coalesce(substring(v_url from '[?]([^#]*)'), '');

  v_profile_handle := NULL;
  IF v_platform = 'tiktok'
     AND v_url_host ~ '(^|[.])tiktok[.]com$'
     AND v_url_path ~ '^/@[A-Za-z0-9._]+$' THEN
    v_profile_handle := substring(v_url_path from '^/@(.+)$');
  ELSIF v_platform = 'instagram'
     AND v_url_host ~ '(^|[.])instagram[.]com$'
     AND v_url_path ~ '^/[A-Za-z0-9._]+$'
     AND lower(split_part(trim(leading '/' from v_url_path), '/', 1))
       NOT IN ('accounts','about','explore','reels','stories','direct','p','ar','developer','legal') THEN
    v_profile_handle := trim(leading '/' from v_url_path);
  ELSIF v_platform = 'youtube'
     AND v_url_host ~ '(^|[.])youtube[.]com$' THEN
    IF v_url_path ~ '^/@[A-Za-z0-9._-]+(/(videos|shorts|featured))?$' THEN
      v_profile_handle := substring(v_url_path from '^/@([^/]+)');
    ELSIF v_url_path ~ '^/(channel|c|user)/[A-Za-z0-9._-]+(/(videos|shorts|featured))?$' THEN
      v_profile_handle := split_part(v_url_path, '/', 3);
    END IF;
  ELSIF v_platform = 'facebook'
     AND v_url_host ~ '(^|[.])(facebook[.]com|fb[.]com)$' THEN
    IF v_url_path ~* '^/profile[.]php$' THEN
      v_profile_handle := substring(v_url_query from '[iI][dD]=([^&]+)');
    ELSIF v_url_path ~ '^/[A-Za-z0-9.]{3,100}$'
      AND lower(trim(leading '/' from v_url_path))
        NOT IN ('share','watch','photo','photos','groups','events','marketplace','login','help','privacy','reel','story','posts') THEN
      v_profile_handle := trim(leading '/' from v_url_path);
    END IF;
  ELSIF v_platform = 'twitch'
     AND v_url_host ~ '(^|[.])twitch[.]tv$'
     AND v_url_path ~ '^/[A-Za-z0-9_]{1,25}$' THEN
    v_profile_handle := trim(leading '/' from v_url_path);
  ELSIF v_platform = 'x'
     AND v_url_host ~ '(^|[.])(x[.]com|twitter[.]com)$'
     AND v_url_path ~ '^/[A-Za-z0-9_]{1,15}$'
     AND lower(trim(leading '/' from v_url_path))
       NOT IN ('home','explore','search','notifications','messages','i','settings','compose','intent') THEN
    v_profile_handle := trim(leading '/' from v_url_path);
  END IF;

  IF coalesce(v_profile_handle, '') = '' THEN
    RAISE EXCEPTION 'Le lien ne semble pas mener directement à un profil public de la plateforme choisie.';
  END IF;
  IF lower(v_profile_handle) <> lower(v_handle) THEN
    RAISE EXCEPTION 'Le nom du compte ne correspond pas au lien du profil. Vérifiez le lien ou l’identifiant.';
  END IF;
  IF v_followers_text !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'Indiquez un nombre entier d’abonnés.';
  END IF;
  v_followers := v_followers_text::bigint;
  IF v_followers < 0 OR v_followers > 1000000000 THEN
    RAISE EXCEPTION 'Nombre d’abonnés hors limites.';
  END IF;
  IF char_length(v_description) < 20 OR char_length(v_description) > 1000 THEN
    RAISE EXCEPTION 'Décrivez votre activité en au moins 20 caractères.';
  END IF;
  IF char_length(v_goal) < 30 OR char_length(v_goal) > 1500 THEN
    RAISE EXCEPTION 'Expliquez votre objectif en au moins 30 caractères.';
  END IF;
  IF jsonb_typeof(v_shop_categories) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Choisissez au moins un type de boutique que vous aimeriez parrainer.';
  END IF;
  IF jsonb_array_length(v_shop_categories) < 1 OR jsonb_array_length(v_shop_categories) > 9
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_shop_categories) AS item(value)
      WHERE item.value NOT IN ('mode','chaussures','sacs','tech','beaute','maison','bebe','autre','all')
    )
    OR (SELECT count(DISTINCT item.value) FROM jsonb_array_elements_text(v_shop_categories) AS item(value))
       <> jsonb_array_length(v_shop_categories)
    OR ('all' IN (SELECT item.value FROM jsonb_array_elements_text(v_shop_categories) AS item(value))
        AND jsonb_array_length(v_shop_categories) <> 1) THEN
    RAISE EXCEPTION 'La sélection des types de boutiques est invalide.';
  END IF;
  IF v_shop_search_status NOT IN ('not_yet','identified_no_agreement','contacted_waiting') THEN
    RAISE EXCEPTION 'Indiquez si vous avez déjà identifié une boutique.';
  END IF;
  IF char_length(v_shop_interest_name) > 160 THEN
    RAISE EXCEPTION 'Le nom de boutique indiqué est trop long.';
  END IF;
  IF char_length(v_product_interests) > 1000 THEN
    RAISE EXCEPTION 'La liste des produits souhaités est trop longue.';
  END IF;
  IF char_length(v_store_content_plan) < 40 OR char_length(v_store_content_plan) > 1800 THEN
    RAISE EXCEPTION 'Décrivez les contenus que vous prévoyez de publier pour une boutique partenaire.';
  END IF;
  IF v_posting_frequency NOT IN ('monthly_2_3','weekly_1_2','weekly_3_4','flexible') THEN
    RAISE EXCEPTION 'Choisissez un rythme de publication réaliste.';
  END IF;
  IF v_primary_objective NOT IN (
    'brand_awareness','shop_visits','sales','product_demonstrations','product_launches','community_trust'
  ) THEN
    RAISE EXCEPTION 'Choisissez un objectif principal de partenariat.';
  END IF;
  IF jsonb_typeof(v_objectives) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Choisissez un objectif de partenariat.';
  END IF;
  IF jsonb_array_length(v_objectives) < 1 OR jsonb_array_length(v_objectives) > 6
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_objectives) AS item(value)
      WHERE item.value NOT IN (
        'brand_awareness','shop_visits','sales','product_demonstrations','product_launches','community_trust'
      )
    )
    OR (SELECT count(DISTINCT item.value) FROM jsonb_array_elements_text(v_objectives) AS item(value))
       <> jsonb_array_length(v_objectives)
    OR NOT (v_objectives ? v_primary_objective) THEN
    RAISE EXCEPTION 'La sélection de vos objectifs est invalide.';
  END IF;
  IF NOT v_rules_accepted OR v_rules_version <> v_current_rules_version THEN
    RAISE EXCEPTION 'Vous devez accepter la version actuelle des Règles de partenariat Ambassadeur VAlex.';
  END IF;

  IF jsonb_typeof(v_methods) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Sélectionnez au moins une méthode de promotion valide.';
  END IF;
  IF jsonb_array_length(v_methods) < 1 OR jsonb_array_length(v_methods) > 6
    OR EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(v_methods) AS method(value)
      WHERE method.value NOT IN ('videos','stories','live','reviews','community','discounts')
    )
    OR (SELECT count(DISTINCT method.value)
        FROM jsonb_array_elements_text(v_methods) AS method(value))
       <> jsonb_array_length(v_methods) THEN
    RAISE EXCEPTION 'Sélectionnez au moins une méthode de promotion valide.';
  END IF;
  IF NOT v_truthful THEN
    RAISE EXCEPTION 'Confirmez l’exactitude des informations et votre autorisation sur ce compte.';
  END IF;

  SELECT status,application_data INTO v_status,v_existing_application_data
  FROM public.influencer_ambassador_applications
  WHERE user_id = v_user
  FOR UPDATE;

  IF v_status = 'suspended' THEN
    RAISE EXCEPTION 'Cette candidature est suspendue. Contactez VAlex.';
  END IF;
  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'Votre candidature est déjà approuvée. Contactez VAlex pour modifier votre profil.';
  END IF;
  IF v_status = 'pending'
    AND coalesce(v_existing_application_data->>'partnership_rules_version','') = v_current_rules_version THEN
    RAISE EXCEPTION 'Votre candidature est déjà en cours d’examen. Attendez la décision de VAlex.';
  END IF;
  -- A pending application created under an older rule version may be updated
  -- once so the candidate can explicitly accept the current version.

  v_application_data := jsonb_build_object(
    'full_name',v_full_name,
    'phone',v_phone,
    'account_email',lower(v_email),
    'country',v_country,
    'city',v_city,
    'activity_category',v_category,
    'platform',v_platform,
    'handle',v_handle,
    'profile_url',v_url,
    'follower_count',v_followers,
    'content_description',v_description,
    'collaboration_goal',v_goal,
    'promotion_methods',v_methods,
    'shop_search_status',v_shop_search_status,
    'shop_interest_name',v_shop_interest_name,
    'preferred_shop_categories',v_shop_categories,
    'product_interests',v_product_interests,
    'store_content_plan',v_store_content_plan,
    'posting_frequency',v_posting_frequency,
    'primary_partnership_objective',v_primary_objective,
    'partnership_objectives',v_objectives,
    'truthful_information',true,
    'partnership_rules_accepted',true,
    'partnership_rules_version',v_current_rules_version,
    'partnership_rules_accepted_at',v_rules_accepted_at
  );

  INSERT INTO public.influencer_ambassador_applications(
    user_id,tiktok_handle,profile_url,application_data,status,review_note,
    reviewed_by,reviewed_at,approval_email_status,approval_email_message_id,
    approval_email_sent_at,approval_email_error,updated_at
  )
  VALUES(
    v_user,
    CASE WHEN v_platform = 'tiktok' THEN v_handle ELSE NULL END,
    CASE WHEN v_platform = 'tiktok' THEN v_url ELSE NULL END,
    v_application_data,'pending',NULL,NULL,NULL,'not_sent',NULL,NULL,NULL,now()
  )
  ON CONFLICT(user_id) DO UPDATE SET
    tiktok_handle = EXCLUDED.tiktok_handle,
    profile_url = EXCLUDED.profile_url,
    application_data = EXCLUDED.application_data,
    status = 'pending',
    review_note = NULL,
    reviewed_by = NULL,
    reviewed_at = NULL,
    approval_email_status = 'not_sent',
    approval_email_message_id = NULL,
    approval_email_sent_at = NULL,
    approval_email_error = NULL,
    updated_at = now()
  RETURNING id INTO v_id;

  DELETE FROM private.influencer_ambassador_ai_reviews
  WHERE application_id = v_id;

  INSERT INTO private.influencer_ambassador_terms_acceptances(
    application_id,user_id,terms_version,terms_snapshot,accepted_at
  )
  VALUES(v_id,v_user,v_current_rules_version,v_rules_snapshot,v_rules_accepted_at);

  INSERT INTO public.influencer_campaign_audit(actor,action,detail)
  VALUES(
    v_user,'ambassador_applied_v2',
    jsonb_build_object(
      'application_id',v_id,
      'platform',v_platform,
      'handle',v_handle,
      'country',v_country,
      'city',v_city,
      'promotion_methods',v_methods,
      'shop_search_status',v_shop_search_status,
      'preferred_shop_categories',v_shop_categories,
      'primary_partnership_objective',v_primary_objective,
      'partnership_objectives',v_objectives,
      'partnership_rules_version',v_current_rules_version,
      'partnership_rules_accepted_at',v_rules_accepted_at
    )
  );

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_ambassador_apply_v2(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_ambassador_apply_v2(jsonb) TO authenticated;
