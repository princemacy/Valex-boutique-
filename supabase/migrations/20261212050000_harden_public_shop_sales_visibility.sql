-- Public storefront analytics must not reveal sales counts for hidden or unapproved shops.
CREATE OR REPLACE FUNCTION public.shop_sales(s uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM private.take_limit('shop_sales', 180, interval '10 minutes');

  RETURN (
    SELECT count(*)
    FROM public.orders o
    JOIN public.shops sh ON sh.id = o.shop_id
    WHERE o.shop_id = s
      AND o.status = 'delivered'
      AND (
        (sh.status = 'approved' AND sh.is_active = true AND sh.is_demo = false)
        OR sh.owner_id = v_uid
        OR public.is_admin()
      )
  );
END;
$function$;

COMMENT ON FUNCTION public.shop_sales(uuid) IS
  'Returns delivered-order counts only for public approved shops, or to the shop owner/admin; rate-limited per caller.';
