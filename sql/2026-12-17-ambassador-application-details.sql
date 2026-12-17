-- VAlex Ambassador application v2: verifiable candidate profile and review email tracking.
-- Keeps the legacy TikTok columns nullable for compatibility with older rows and dashboards.
ALTER TABLE public.influencer_ambassador_applications
  ALTER COLUMN tiktok_handle DROP NOT NULL,
  ALTER COLUMN profile_url DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS application_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS approval_email_status text NOT NULL DEFAULT 'not_sent',
  ADD COLUMN IF NOT EXISTS approval_email_message_id text,
  ADD COLUMN IF NOT EXISTS approval_email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_email_error text;

ALTER TABLE public.influencer_ambassador_applications
  DROP CONSTRAINT IF EXISTS influencer_ambassador_applications_application_data_check,
  ADD CONSTRAINT influencer_ambassador_applications_application_data_check
    CHECK (jsonb_typeof(application_data) = 'object'),
  DROP CONSTRAINT IF EXISTS influencer_ambassador_applications_approval_email_status_check,
  ADD CONSTRAINT influencer_ambassador_applications_approval_email_status_check
    CHECK (approval_email_status IN ('not_sent','accepted_by_provider','failed')),
  DROP CONSTRAINT IF EXISTS influencer_ambassador_applications_approval_email_error_check,
  ADD CONSTRAINT influencer_ambassador_applications_approval_email_error_check
    CHECK (approval_email_error IS NULL OR length(approval_email_error) <= 500);

COMMENT ON COLUMN public.influencer_ambassador_applications.application_data IS
  'Profil structuré du candidat Ambassadeur. L’adresse e-mail est fournie par auth.users et non par le navigateur.';
COMMENT ON COLUMN public.influencer_ambassador_applications.approval_email_status IS
  'État de la demande d’envoi de l’e-mail de décision; accepted_by_provider ne garantit pas la livraison en boîte.';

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
  v_truthful boolean := coalesce((p_payload->>'truthful_information')::boolean,false);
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
    'truthful_information',true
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

  INSERT INTO public.influencer_campaign_audit(actor,action,detail)
  VALUES(
    v_user,'ambassador_applied_v2',
    jsonb_build_object(
      'application_id',v_id,
      'platform',v_platform,
      'handle',v_handle,
      'country',v_country,
      'city',v_city,
      'promotion_methods',v_methods
    )
  );

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_ambassador_apply_v2(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_ambassador_apply_v2(jsonb) TO authenticated;
