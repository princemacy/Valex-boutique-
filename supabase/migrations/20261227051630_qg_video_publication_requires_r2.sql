CREATE OR REPLACE FUNCTION public.admin_qg_video_decide(
  p_video uuid,
  p_status text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  v_id uuid;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.' USING errcode='42501';
  END IF;

  -- Le QG peut classer un contenu pour revue technique ou le refuser.
  -- La publication reste réservée au pipeline R2/IA qui prépare le fichier public.
  IF p_status NOT IN ('rejected','quarantined') THEN
    RAISE EXCEPTION 'Décision vidéo invalide : publication directe interdite.' USING errcode='22023';
  END IF;
  IF length(coalesce(p_note,'')) > 1000 OR length(btrim(coalesce(p_note,''))) < 3 THEN
    RAISE EXCEPTION 'Une justification de trois caractères minimum est obligatoire.' USING errcode='22023';
  END IF;

  UPDATE public.video_posts
  SET moderation_status = p_status,
      moderation_note = left(btrim(p_note),1000),
      moderation_provider = 'manual',
      moderation_model = NULL,
      moderation_confidence = NULL,
      moderation_categories = CASE
        WHEN p_status='quarantined' THEN jsonb_build_array('technical_review')
        ELSE jsonb_build_array('manual_review')
      END,
      moderation_version = coalesce(moderation_version,2)
  WHERE id = p_video
    AND (
      moderation_status = 'pending'
      OR (
        p_status='rejected'
        AND moderation_status='quarantined'
        AND moderation_categories @> jsonb_build_array('technical_review')
      )
    )
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Vidéo introuvable, déjà traitée ou non admissible.' USING errcode='P0002';
  END IF;

  PERFORM public.record_admin_log(
    'video_moderation_' || p_status,
    'video_post',
    v_id,
    jsonb_build_object('status',p_status,'note',left(coalesce(p_note,''),500))
  );

  RETURN jsonb_build_object('ok',true,'id',v_id,'status',p_status,'publicly_published',false);
END
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_video_decide(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_video_decide(uuid,text,text) TO authenticated;
