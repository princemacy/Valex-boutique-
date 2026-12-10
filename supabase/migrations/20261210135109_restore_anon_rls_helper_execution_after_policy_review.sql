-- Restore anon EXECUTE on five SECURITY DEFINER helpers that are
-- intentionally called by PUBLIC RLS policies. Their function bodies
-- return false/null for anon because auth.uid() is null. Revoking EXECUTE
-- breaks anonymous storefront reads and order-policy evaluation.
-- Keep these grants until the PUBLIC policies are split by role.

begin;

grant execute on function public.can_see_order(uuid) to anon, authenticated, service_role;
grant execute on function public.is_admin() to anon, authenticated, service_role;
grant execute on function public.my_relay() to anon, authenticated, service_role;
grant execute on function public.owns_product(uuid) to anon, authenticated, service_role;
grant execute on function public.owns_shop(uuid) to anon, authenticated, service_role;

commit;
