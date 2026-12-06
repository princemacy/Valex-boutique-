-- VAlex security cleanup: add pg_temp last to SECURITY DEFINER trigger search paths.
-- All application tables/functions referenced by these triggers are schema-qualified.
ALTER FUNCTION public.guard_profile_identity_unique() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.guard_shop_identity_unique() SET search_path = pg_catalog, public, pg_temp;
