CREATE OR REPLACE FUNCTION public.admin_qg_order_acceptance_reviews(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  lim integer := least(greatest(coalesce(p_limit,100),1),200);
  result jsonb;
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Accès réservé au QG avec double vérification.' USING errcode='42501';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb)
  INTO result
  FROM (
    SELECT r.order_id, o.number AS order_number, r.shop_id, s.name AS shop_name,
           r.buyer_id, p.username AS buyer_username,
           p.first_name AS buyer_first_name, p.last_name AS buyer_last_name,
           r.rating, left(coalesce(r.comment,''),500) AS comment, r.created_at
    FROM private.order_acceptance_reviews r
    LEFT JOIN public.orders o ON o.id=r.order_id
    LEFT JOIN public.shops s ON s.id=r.shop_id
    LEFT JOIN public.profiles p ON p.id=r.buyer_id
    ORDER BY r.created_at DESC
    LIMIT lim
  ) x;

  RETURN jsonb_build_object(
    'generated_at',now(),
    'count',jsonb_array_length(result),
    'reviews',result
  );
END
$function$;

REVOKE ALL ON FUNCTION public.admin_qg_order_acceptance_reviews(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_qg_order_acceptance_reviews(integer) TO authenticated;
