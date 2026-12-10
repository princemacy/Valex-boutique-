-- These helpers are referenced by RLS policies whose target role is PUBLIC.
-- Keep them callable by the Supabase API roles explicitly; each helper returns
-- false/NULL for unauthenticated callers and the functions are needed for RLS evaluation.
GRANT EXECUTE ON FUNCTION public.can_see_order(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_relay() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owns_product(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owns_shop(uuid) TO anon, authenticated, service_role;
