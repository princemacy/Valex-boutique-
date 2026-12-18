-- Versioned Ambassador partnership application: shop preferences, publishing plan and mandatory rule acceptance.
-- Rules acceptance is stored as an immutable private snapshot and independently enforced by the database.

CREATE TABLE IF NOT EXISTS private.influencer_ambassador_terms_acceptances (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id uuid NOT NULL
    REFERENCES public.influencer_ambassador_applications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version text NOT NULL
    CHECK (char_length(terms_version) BETWEEN 1 AND 80),
  terms_snapshot jsonb NOT NULL
    CHECK (jsonb_typeof(terms_snapshot) = 'array' AND jsonb_array_length(terms_snapshot) BETWEEN 1 AND 20),
  accepted_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS influencer_ambassador_terms_acceptances_user_idx
  ON private.influencer_ambassador_terms_acceptances(user_id,accepted_at DESC);

REVOKE ALL ON TABLE private.influencer_ambassador_terms_acceptances FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT SELECT ON TABLE private.influencer_ambassador_terms_acceptances TO service_role;

COMMENT ON TABLE private.influencer_ambassador_terms_acceptances IS
  'Historique privé et append-only des versions des Règles de partenariat Ambassadeur VAlex acceptées par chaque candidat.';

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
  v_followers bigint;
  v_followers_text text := trim(coalesce(p_payload->>'follower_count',''));
  v_description text := trim(coalesce(p_payload->>'content_description',''));
  v_goal text := trim(coalesce(p_payload->>'collaboration_goal',''));
  v_methods jsonb := p_payload->'promotion_methods';
  v_shop_categories jsonb := p_payload->'preferred_shop_categories';
  v_objectives jsonb := p_payload->'partnership_objectives';
  v_product_interests text := trim(coalesce(p_payload->>'product_interests',''));
  v_store_content_plan text := trim(coalesce(p_payload->>'store_content_plan',''));
  v_posting_frequency text := lower(trim(coalesce(p_payload->>'posting_frequency','')));
  v_truthful boolean := coalesce((p_payload->>'truthful_information')::boolean,false);
  v_rules_accepted boolean := coalesce((p_payload->>'partnership_rules_accepted')::boolean,false);
  v_rules_version text := trim(coalesce(p_payload->>'partnership_rules_version',''));
  v_current_rules_version constant text := '2026-12-18-v1';
  v_rules_accepted_at timestamptz := now();
  v_rules_snapshot constant jsonb := jsonb_build_array(
    'Exactitude : fournir des informations sincères et maintenir à jour les coordonnées et profils indiqués dans la candidature.',
    'Autorisation : promouvoir uniquement les boutiques, marques, produits, prix et offres que le vendeur a autorisés. Ne jamais publier au nom d’une boutique sans accord.',
    'Contenu honnête : présenter les caractéristiques et limites des produits sans inventer de résultats, de garanties, de témoignages ou de promotions. Les avis doivent refléter une expérience réelle.',
    'Transparence : signaler clairement à votre audience lorsqu’un contenu est réalisé dans le cadre d’un partenariat ou peut générer une commission, conformément aux règles de la plateforme utilisée.',
    'Respect : ne pas publier de contenu trompeur, haineux, harcelant, diffamatoire, illicite ou portant atteinte aux droits d’auteur, aux marques ou à la vie privée d’autrui.',
    'Aucune fraude : ne pas acheter de faux abonnés ou interactions, fabriquer de commandes, détourner des liens ou codes, s’attribuer de fausses ventes ni manipuler le suivi des commissions.',
    'Confidentialité et accès : ne pas partager les informations privées des vendeurs ou clients et ne pas utiliser un compte, une donnée ou une autorisation qui ne vous a pas été expressément accordée.',
    'Produits et plateformes : respecter les lois applicables, les règles des réseaux sociaux et les restrictions de publication. Ne pas promouvoir de produit interdit ou non autorisé par le vendeur.',
    'Commissions : le vendeur fixe le taux de chaque boutique entre 2 % et 25 % et le présente avant l’autorisation. Les commissions portent sur les ventes effectivement payées, après réductions et hors frais de livraison. Une commande annulée ou remboursée ne génère pas de commission. Aucun revenu n’est garanti.',
    'Contrôle du programme : VAlex peut demander des précisions, refuser une candidature ou suspendre un accès en cas d’informations fausses, de fraude ou de non-respect des présentes règles. L’approbation du programme ne donne pas automatiquement accès à une boutique.',
    'Chaque boutique reste libre d’accepter ou de refuser votre demande de partenariat et de définir les autorisations accordées.'
  );
  v_status text;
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
  IF (v_platform = 'tiktok' AND v_url !~* '^https://([a-z0-9-]+\.)*tiktok\.com/@[A-Za-z0-9._]+/?$')
    OR (v_platform = 'instagram' AND v_url !~* '^https://([a-z0-9-]+\.)*instagram\.com/[A-Za-z0-9._]+/?$')
    OR (v_platform = 'youtube' AND v_url !~* '^https://([a-z0-9-]+\.)*youtube\.com/(@[A-Za-z0-9._-]+|channel/[A-Za-z0-9_-]+|c/[A-Za-z0-9._-]+|user/[A-Za-z0-9._-]+)/?$')
    OR (v_platform = 'facebook' AND v_url !~* '^https://([a-z0-9-]+\.)*facebook\.com/[A-Za-z0-9._/?=&-]+$')
    OR (v_platform = 'twitch' AND v_url !~* '^https://([a-z0-9-]+\.)*twitch\.tv/[A-Za-z0-9_]+/?$')
    OR (v_platform = 'x' AND v_url !~* '^https://([a-z0-9-]+\.)*(x\.com|twitter\.com)/[A-Za-z0-9_]+/?$') THEN
    RAISE EXCEPTION 'Le lien ne correspond pas à la plateforme choisie.';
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
  IF jsonb_array_length(v_shop_categories) < 1 OR jsonb_array_length(v_shop_categories) > 14
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_shop_categories) AS item(value)
      WHERE item.value NOT IN (
        'fashion_accessories','beauty_personal_care','phones_accessories','electronics_computers',
        'home_kitchen','food_grocery','sports_fitness','gaming_entertainment','books_education',
        'baby_family','auto_moto','services','other','all'
      )
    )
    OR (SELECT count(DISTINCT item.value) FROM jsonb_array_elements_text(v_shop_categories) AS item(value))
       <> jsonb_array_length(v_shop_categories)
    OR ('all' IN (SELECT item.value FROM jsonb_array_elements_text(v_shop_categories) AS item(value))
        AND jsonb_array_length(v_shop_categories) <> 1) THEN
    RAISE EXCEPTION 'La sélection des types de boutiques est invalide.';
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
  IF jsonb_typeof(v_objectives) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Choisissez au moins un objectif de partenariat.';
  END IF;
  IF jsonb_array_length(v_objectives) < 1 OR jsonb_array_length(v_objectives) > 6
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_objectives) AS item(value)
      WHERE item.value NOT IN (
        'brand_awareness','shop_visits','sales','product_demonstrations','product_launches','community_trust'
      )
    )
    OR (SELECT count(DISTINCT item.value) FROM jsonb_array_elements_text(v_objectives) AS item(value))
       <> jsonb_array_length(v_objectives) THEN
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

  SELECT status INTO v_status
  FROM public.influencer_ambassador_applications
  WHERE user_id = v_user
  FOR UPDATE;

  IF v_status = 'suspended' THEN
    RAISE EXCEPTION 'Cette candidature est suspendue. Contactez VAlex.';
  END IF;
  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'Votre candidature est déjà approuvée. Contactez VAlex pour modifier votre profil.';
  END IF;
  IF v_status = 'pending' THEN
    RAISE EXCEPTION 'Votre candidature est déjà en cours d’examen. Attendez la décision de VAlex.';
  END IF;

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
    'preferred_shop_categories',v_shop_categories,
    'product_interests',v_product_interests,
    'store_content_plan',v_store_content_plan,
    'posting_frequency',v_posting_frequency,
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
      'preferred_shop_categories',v_shop_categories,
      'partnership_objectives',v_objectives,
      'partnership_rules_version',v_current_rules_version,
      'partnership_rules_accepted_at',v_rules_accepted_at
    )
  );

  RETURN v_id;
END;
$function$;


