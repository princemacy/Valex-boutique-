CREATE OR REPLACE FUNCTION public.admin_qg_ambassador_terms_list(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
DECLARE
  lim integer := least(greatest(coalesce(p_limit,100),1),200);
  result jsonb;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.' USING errcode='42501';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.accepted_at DESC),'[]'::jsonb)
  INTO result
  FROM (
    SELECT a.application_id, a.user_id, a.terms_version, a.accepted_at,
           p.username, p.first_name, p.last_name,
           app.tiktok_handle, app.status AS application_status
    FROM private.influencer_ambassador_terms_acceptances a
    LEFT JOIN public.profiles p ON p.id=a.user_id
    LEFT JOIN public.influencer_ambassador_applications app ON app.id=a.application_id
    ORDER BY a.accepted_at DESC
    LIMIT lim
  ) x;

  RETURN result;
END
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_ambassador_terms_list(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_ambassador_terms_list(integer) TO authenticated;
