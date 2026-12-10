-- Tighten public EXECUTE grants for SECURITY DEFINER ownership helpers.
-- Public storefront RPCs remain available; identity/ownership helpers are authenticated-only.
REVOKE EXECUTE ON FUNCTION public.can_see_order(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.my_relay() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owns_product(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owns_shop(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.can_see_order(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_relay() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owns_product(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owns_shop(uuid) TO authenticated, service_role;

-- Keep the public trust card useful without disclosing internal strike counts.
CREATE OR REPLACE FUNCTION public.shop_trust(s uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_can_view_internal boolean := auth.uid() IS NOT NULL
    AND (public.owns_shop(s) OR public.is_admin());
BEGIN
  PERFORM private.take_limit('shop_trust', 120, interval '10 minutes');

  RETURN jsonb_build_object(
    'verified', (SELECT is_verified FROM public.shops WHERE id = s),
    'verified_at', (SELECT max(decided_at) FROM public.verification_requests WHERE shop_id = s AND status = 'approved'),
    'strikes', CASE WHEN v_can_view_internal
      THEN (SELECT count(*) FROM public.strikes WHERE shop_id = s AND expires_at > now())
      ELSE NULL END,
    'accept_hours', (SELECT round(avg(extract(epoch FROM (confirmed_at - created_at)) / 3600)::numeric, 1)
                     FROM public.orders WHERE shop_id = s AND confirmed_at IS NOT NULL),
    'delivered', (SELECT count(*) FROM public.orders WHERE shop_id = s AND status = 'delivered'),
    'cancel_rate', (SELECT CASE WHEN count(*) = 0 THEN NULL
                         ELSE round(100.0 * count(*) FILTER (WHERE status = 'cancelled') / count(*))
                    END FROM public.orders WHERE shop_id = s),
    'since', (SELECT created_at FROM public.shops WHERE id = s),
    'return_policy', (SELECT return_policy FROM public.shops WHERE id = s)
  );
END
$function$;

-- This credential mutation RPC must remain service-role only.
REVOKE EXECUTE ON FUNCTION public.admin_ai_provider_secret_set(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ai_provider_secret_set(text, text) TO service_role;
