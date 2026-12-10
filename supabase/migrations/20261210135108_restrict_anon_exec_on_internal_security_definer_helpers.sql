-- Restrict anonymous execution of identity/ownership helper RPCs.
-- These helpers are used by authenticated RLS policies and internal RPCs;
-- they must not be callable with the public anon key.
-- Keep authenticated and service_role access unchanged.

begin;

revoke execute on function public.can_see_order(uuid) from public, anon;
grant execute on function public.can_see_order(uuid) to authenticated, service_role;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

revoke execute on function public.my_relay() from public, anon;
grant execute on function public.my_relay() to authenticated, service_role;

revoke execute on function public.owns_product(uuid) from public, anon;
grant execute on function public.owns_product(uuid) to authenticated, service_role;

revoke execute on function public.owns_shop(uuid) from public, anon;
grant execute on function public.owns_shop(uuid) to authenticated, service_role;

commit;
