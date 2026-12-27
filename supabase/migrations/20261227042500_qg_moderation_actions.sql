CREATE OR REPLACE FUNCTION public.admin_qg_chat_report_decide(
  p_report bigint,
  p_status text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  v_id bigint;
  v_old text;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.' USING errcode='42501';
  END IF;
  IF p_status NOT IN ('reviewed','dismissed') THEN
    RAISE EXCEPTION 'Statut de signalement invalide.' USING errcode='22023';
  END IF;
  IF length(coalesce(p_note,'')) > 1000 THEN
    RAISE EXCEPTION 'Note trop longue.' USING errcode='22023';
  END IF;

  UPDATE public.chat_reports
  SET status = p_status
  WHERE id = p_report AND status = 'open'
  RETURNING id, status INTO v_id, v_old;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Signalement introuvable ou déjà traité.' USING errcode='P0002';
  END IF;

  PERFORM public.record_admin_log(
    'chat_report_' || p_status,
    'chat_report',
    NULL,
    jsonb_build_object('report_id',v_id,'status',p_status,'note',left(coalesce(p_note,''),500))
  );

  RETURN jsonb_build_object('ok',true,'id',v_id,'status',p_status);
END
$function$;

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
  IF p_status NOT IN ('published','rejected','quarantined') THEN
    RAISE EXCEPTION 'Décision vidéo invalide.' USING errcode='22023';
  END IF;
  IF length(coalesce(p_note,'')) > 1000 THEN
    RAISE EXCEPTION 'Note trop longue.' USING errcode='22023';
  END IF;
  IF p_status IN ('rejected','quarantined') AND length(btrim(coalesce(p_note,''))) < 3 THEN
    RAISE EXCEPTION 'Une justification est obligatoire pour refuser ou mettre en quarantaine.' USING errcode='22023';
  END IF;

  UPDATE public.video_posts
  SET moderation_status = p_status,
      moderation_note = nullif(btrim(p_note),''),
      moderation_provider = 'manual',
      moderation_model = NULL,
      moderation_confidence = NULL,
      moderation_categories = CASE WHEN p_status='published' THEN '[]'::jsonb ELSE jsonb_build_array('manual_review') END,
      moderation_version = coalesce(moderation_version,2)
  WHERE id = p_video AND moderation_status = 'pending'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Vidéo introuvable ou déjà modérée.' USING errcode='P0002';
  END IF;

  PERFORM public.record_admin_log(
    'video_moderation_' || p_status,
    'video_post',
    v_id,
    jsonb_build_object('status',p_status,'note',left(coalesce(p_note,''),500))
  );

  RETURN jsonb_build_object('ok',true,'id',v_id,'status',p_status);
END
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_chat_report_decide(bigint,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_qg_video_decide(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_chat_report_decide(bigint,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_qg_video_decide(uuid,text,text) TO authenticated;
