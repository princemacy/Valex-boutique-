-- Internal AI pre-review for Ambassador applications.
-- Evidence and model notes stay in the private schema; applicants cannot read them.
CREATE TABLE IF NOT EXISTS private.influencer_ambassador_ai_reviews (
  application_id uuid PRIMARY KEY
    REFERENCES public.influencer_ambassador_applications(id) ON DELETE CASCADE,
  status text NOT NULL
    CHECK (status IN ('processing','approved','rejected','manual_review','failed')),
  confidence numeric(4,3)
    CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  summary_fr text
    CHECK (summary_fr IS NULL OR char_length(summary_fr) <= 1500),
  admin_notes_fr text
    CHECK (admin_notes_fr IS NULL OR char_length(admin_notes_fr) <= 3000),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence) = 'array'),
  provider text,
  model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.influencer_ambassador_ai_reviews FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE private.influencer_ambassador_ai_reviews TO service_role;

COMMENT ON TABLE private.influencer_ambassador_ai_reviews IS
  'Résultats privés de la pré-vérification automatique des candidatures Ambassadeur. Les candidats ne peuvent pas lire les preuves ni les notes internes.';

CREATE OR REPLACE FUNCTION public.influencer_ambassador_ai_review_save(
  p_application uuid,
  p_status text,
  p_confidence numeric DEFAULT NULL,
  p_summary_fr text DEFAULT NULL,
  p_admin_notes_fr text DEFAULT NULL,
  p_evidence jsonb DEFAULT '[]'::jsonb,
  p_provider text DEFAULT NULL,
  p_model text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  v_application public.influencer_ambassador_applications%rowtype;
  v_existing private.influencer_ambassador_ai_reviews%rowtype;
  v_code text;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Réservé au service de vérification VAlex.'
      USING errcode = '42501';
  END IF;

  IF p_status NOT IN ('processing','approved','rejected','manual_review','failed') THEN
    RAISE EXCEPTION 'État de vérification invalide.';
  END IF;
  IF p_confidence IS NOT NULL AND (p_confidence < 0 OR p_confidence > 1) THEN
    RAISE EXCEPTION 'Niveau de confiance invalide.';
  END IF;
  IF p_summary_fr IS NOT NULL AND char_length(p_summary_fr) > 1500 THEN
    RAISE EXCEPTION 'Résumé de vérification trop long.';
  END IF;
  IF p_admin_notes_fr IS NOT NULL AND char_length(p_admin_notes_fr) > 3000 THEN
    RAISE EXCEPTION 'Notes de vérification trop longues.';
  END IF;
  IF p_evidence IS NULL OR jsonb_typeof(p_evidence) <> 'array'
    OR pg_column_size(p_evidence) > 32000 THEN
    RAISE EXCEPTION 'Pièces de vérification invalides.';
  END IF;

  SELECT * INTO v_application
  FROM public.influencer_ambassador_applications
  WHERE id = p_application
  FOR UPDATE;

  IF v_application.id IS NULL THEN
    RAISE EXCEPTION 'Candidature introuvable.';
  END IF;

  SELECT * INTO v_existing
  FROM private.influencer_ambassador_ai_reviews
  WHERE application_id = p_application
  FOR UPDATE;

  -- Do not overwrite a human decision or a completed automated decision.
  IF v_application.status <> 'pending' THEN
    RETURN v_application.status;
  END IF;
  IF v_existing.status IN ('approved','rejected','manual_review')
    AND p_status IN ('processing','failed') THEN
    RETURN v_existing.status;
  END IF;
  IF p_status = 'processing'
    AND v_existing.status = 'processing'
    AND v_existing.updated_at > now() - interval '5 minutes' THEN
    RETURN 'busy';
  END IF;

  IF p_status IN ('approved','rejected') THEN
    UPDATE public.influencer_ambassador_applications
    SET status = p_status,
        review_note = NULL,
        reviewed_by = NULL,
        reviewed_at = now(),
        updated_at = now()
    WHERE id = p_application;

    IF p_status = 'approved'
      AND NOT EXISTS (
        SELECT 1 FROM public.influencer_referral_codes
        WHERE user_id = v_application.user_id
      ) THEN
      LOOP
        v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,10));
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM public.influencer_referral_codes WHERE code = v_code
        );
      END LOOP;
      INSERT INTO public.influencer_referral_codes(user_id,code)
      VALUES(v_application.user_id,v_code);
    END IF;
  END IF;

  INSERT INTO private.influencer_ambassador_ai_reviews(
    application_id,status,confidence,summary_fr,admin_notes_fr,evidence,
    provider,model,updated_at
  )
  VALUES(
    p_application,p_status,p_confidence,nullif(trim(p_summary_fr),''),
    nullif(trim(p_admin_notes_fr),''),p_evidence,
    nullif(trim(p_provider),''),nullif(trim(p_model),''),now()
  )
  ON CONFLICT(application_id) DO UPDATE SET
    status = EXCLUDED.status,
    confidence = EXCLUDED.confidence,
    summary_fr = EXCLUDED.summary_fr,
    admin_notes_fr = EXCLUDED.admin_notes_fr,
    evidence = EXCLUDED.evidence,
    provider = EXCLUDED.provider,
    model = EXCLUDED.model,
    updated_at = now();

  RETURN p_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_ambassador_ai_review_save(
  uuid,text,numeric,text,text,jsonb,text,text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.influencer_ambassador_ai_review_save(
  uuid,text,numeric,text,text,jsonb,text,text
) TO service_role;

CREATE OR REPLACE FUNCTION public.influencer_ambassador_ai_review_admin_list()
RETURNS TABLE(
  application_id uuid,
  review_status text,
  confidence numeric,
  summary_fr text,
  admin_notes_fr text,
  evidence jsonb,
  provider text,
  model text,
  review_updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Réservé à l’administration VAlex avec MFA.'
      USING errcode = '42501';
  END IF;

  RETURN QUERY
  SELECT
    r.application_id,r.status,r.confidence,r.summary_fr,r.admin_notes_fr,
    r.evidence,r.provider,r.model,r.updated_at
  FROM private.influencer_ambassador_ai_reviews r
  ORDER BY r.updated_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_ambassador_ai_review_admin_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_ambassador_ai_review_admin_list() TO authenticated;
